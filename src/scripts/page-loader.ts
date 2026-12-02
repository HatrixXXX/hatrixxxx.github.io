import { waitForImages, waitForImageSource } from '@/lib/image-readiness';
import { animate, createTimeline, cubicBezier, waapi } from 'animejs';

/**
 * 全站页面加载遮罩（page-loader.ts）
 *
 * 架构说明
 * --------
 * PageLoader.astro 输出完整遮罩内容。首页首次硬导航由 head 内联脚本在首帧前
 * 标记 data-initial-page-loader，本脚本接管后改用 pl-visible class 控制显示。
 *
 * 触发规则
 * --------
 * - 直接打开或刷新页面时显示圆环加载器。
 * - 跨页面同源 HTML 客户端跳转显示左右双瓣遮罩。
 * - 外部链接、非 HTML 目标（/rss.xml 等）不触发。
 *
 * 时序
 * ----
 * VT 导航:
 *   astro:before-preparation → 两瓣闭合，与目标页请求并行
 *   闭合完成后交换页面；背景或首页资源就绪后两瓣展开
 *   导航中断时由 abort signal 收回遮罩
 *
 * 硬导航:
 *   astro:page-load → showLoader() + 快速跑满 → complete()
 *
 * 硬导航首页:
 *   head 同步标记 → 首帧显示 0% → DOMContentLoaded 接管并跑到 85%
 *   → waitHomeDone() → complete()
 *
 * 异常情况
 * --------
 * - 切换标签页只让帷幕闭合动画立即到位，保留导航与资源等待。
 * - 仅从 bfcache 恢复旧文档时清理遗留 pending；重新可见不代表导航中断。
 * - The 8s deadline covers player layout only. Home artwork waits for readiness;
 *   a 30s stalled request fails closed for the character instead of blocking forever.
 */

const HOME_DEADLINE_MS = 8_000;
const SHUTTER_CLOSE_FALLBACK_MS = 540;
const PAGE_READINESS_FAILURE_MS = 15_000;
const HOME_READINESS_FAILURE_MS = 30_000;

/** 判断目标是否是应该显示加载页的同源 HTML 页面 */
function isSameOriginPage(url: URL): boolean {
  if (url.origin !== location.origin) return false;
  // 排除明确的非 HTML 扩展名
  const ext = url.pathname.split('.').pop()?.toLowerCase() ?? '';
  const nonHtml = ['xml', 'json', 'txt', 'pdf', 'zip', 'png', 'jpg', 'svg', 'ico', 'webp'];
  return !nonHtml.includes(ext);
}

// ── DOM 模板 ──────────────────────────────────────────────────────────────────

const INNER_HTML = `
  <div class="pl-ring-wrap">
    <svg class="pl-svg" viewBox="0 0 200 200" aria-hidden="true">
      <circle class="pl-track" cx="100" cy="100" r="80"/>
      <circle class="pl-arc pl-arc--halo" cx="100" cy="100" r="80"
              pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
      <circle class="pl-arc pl-arc--tube" cx="100" cy="100" r="80"
              pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
      <circle class="pl-arc pl-arc--body" cx="100" cy="100" r="80"
              pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
    </svg>
    <div class="pl-pct" aria-hidden="true">
      <span class="pl-pct-num">0%</span>
    </div>
  </div>
  <div class="pl-label" aria-label="加载中">
    <span class="pl-text pl-text--halo" aria-hidden="true">LOADING</span>
    <span class="pl-text pl-text--tube"  aria-hidden="true">LOADING</span>
    <span class="pl-text pl-text--core"  aria-hidden="true">LOADING</span>
  </div>`;

// ── State ─────────────────────────────────────────────────────────────────────

const SHUTTER_HTML = `
  <div class="pl-shutter-leaf pl-shutter-leaf--left"></div>
  <div class="pl-shutter-leaf pl-shutter-leaf--right"></div>`;

interface State {
  el:       HTMLElement;
  arcs:     SVGCircleElement[];
  numEl:    HTMLElement | null;
  mode:     'initial' | 'transition';
  progress: number;
  progressMotion?: ReturnType<typeof animate>;
  shutterMotion?: ReturnType<typeof createTimeline>;
  openingMotion?: ReturnType<typeof waapi.animate>[];
  shutterClosed?: boolean;
  cleanup?: () => void;
  finished: boolean;
}

function buildState(el: HTMLElement, mode: State['mode']): State {
  return {
    el,
    arcs:  Array.from(el.querySelectorAll<SVGCircleElement>('.pl-arc')),
    numEl: el.querySelector<HTMLElement>('.pl-pct-num'),
    mode,
    progress: 0, finished: false,
  };
}

function applyPct(s: State, pct: number): void {
  const p = Math.max(0, Math.min(100, pct));
  s.progress = p;
  s.arcs.forEach(a => a.setAttribute('stroke-dashoffset', String(100 - p)));
  if (s.numEl) s.numEl.textContent = `${Math.round(p)}%`;
}

/** ease-out cubic 假进度推到 target */
function fakeProgress(s: State, target: number, ms = 2400): void {
  s.progressMotion?.cancel();
  const value = { pct: s.progress };
  s.progressMotion = animate(value, {
    pct: target,
    duration: ms,
    ease: 'out(3)',
    onUpdate: () => { if (!s.finished) applyPct(s, value.pct); },
  });
}

// ── Show / Complete ───────────────────────────────────────────────────────────

let activeLoader: State | null = null;
let shutterWarmupScheduled = false;

function scheduleShutterWarmup(): void {
  if (shutterWarmupScheduled) return;
  shutterWarmupScheduled = true;
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return;

  const warmup = () => {
    void waitForImageSource(new URL('/assets/transitions/mecha-shutter-v1.webp', location.href).href);
  };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(warmup);
  else window.setTimeout(warmup, 1200);
}

function closeShutter(s: State): ReturnType<typeof createTimeline> | undefined {
  const left = s.el.querySelector<HTMLElement>('.pl-shutter-leaf--left');
  const right = s.el.querySelector<HTMLElement>('.pl-shutter-leaf--right');
  if (!left || !right) return;
  const ease = cubicBezier(.65, 0, .25, 1);
  const motion = createTimeline({ autoplay: false })
    .sync(waapi.animate(left, {
      transform: ['translateX(-50%)', 'translateX(0)'],
      duration: 460,
      ease,
      autoplay: false,
    }), 0)
    .sync(waapi.animate(right, {
      transform: ['translateX(50%)', 'translateX(0)'],
      duration: 460,
      ease,
      autoplay: false,
    }), 0);
  motion.play();
  return motion;
}

function showLoader(mode: State['mode'] = 'initial'): State | null {
  const el = document.getElementById('page-loader');
  if (!el) return null;
  el.innerHTML = mode === 'transition' ? SHUTTER_HTML : INNER_HTML;
  el.classList.remove('pl-done', 'pl-transition', 'pl-closed');
  el.classList.add('pl-visible');
  if (mode === 'transition') {
    el.classList.add('pl-transition');
    el.classList.add('pl-closed');
  }
  delete document.documentElement.dataset.initialPageLoader;
  const s = buildState(el, mode);
  activeLoader = s;
  applyPct(s, 0);
  if (mode === 'transition' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    s.shutterMotion = closeShutter(s);
  }
  return s;
}

function waitForShutterClose(s: State): Promise<void> {
  if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    s.shutterMotion?.complete();
    s.shutterClosed = true;
    return Promise.resolve();
  }
  const shutterMotion = s.shutterMotion;
  if (!shutterMotion) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(fallback);
      s.shutterClosed = true;
      resolve();
    };
    const fallback = window.setTimeout(() => {
      shutterMotion.complete();
      finish();
    }, SHUTTER_CLOSE_FALLBACK_MS);
    void shutterMotion.then(finish);
  });
}

function complete(s: State): void {
  if (s.finished || activeLoader !== s) return;
  s.finished = true;
  s.progressMotion?.cancel();
  applyPct(s, 100);
  s.el.classList.add('pl-done');
  const cleanup = (): void => {
    if (activeLoader !== s) return;
    s.shutterMotion?.revert();
    s.openingMotion?.forEach((motion) => motion.revert());
    s.cleanup = undefined;
    activeLoader = null;
    delete document.documentElement.dataset.initialPageLoader;
    delete document.documentElement.dataset.initialPageLoaderStartedAt;
    s.el.classList.remove('pl-visible', 'pl-done', 'pl-transition', 'pl-closed');
    s.el.innerHTML = '';
    scheduleShutterWarmup();
  };
  s.cleanup = cleanup;
  if (s.mode === 'transition') {
    if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.setTimeout(cleanup, 0);
      return;
    }
    const leaves = [...s.el.querySelectorAll<HTMLElement>('.pl-shutter-leaf')];
    const transforms = s.shutterClosed
      ? ['translateX(0)', 'translateX(0)'] as const
      : leaves.map((leaf) => getComputedStyle(leaf).transform) as [string, string];
    s.shutterMotion?.revert();
    leaves.forEach((leaf, index) => { leaf.style.transform = transforms[index]; });
    s.openingMotion = leaves.map((leaf, index) => waapi.animate(leaf, {
      transform: [transforms[index], index === 0 ? 'translateX(-50%)' : 'translateX(50%)'],
      duration: 460,
      ease: cubicBezier(.65, 0, .25, 1),
    }));
    void Promise.all(s.openingMotion.map((motion) => motion.then())).then(cleanup);
    window.setTimeout(cleanup, 700);
    return;
  }
  s.el.addEventListener('transitionend', cleanup, { once: true });
  window.setTimeout(cleanup, 360); // transitionend 兜底
}

// ── 首页：等背景图、立绘终态和播放器布局就绪 ─────────────────────────────────

let cancelHomeWait: ((resetOverlay?: boolean) => void) | null = null;

function waitForState(
  element: HTMLElement | null,
  key: string,
  terminal: readonly string[],
  eventName: string,
  signal: AbortSignal,
): Promise<void> {
  if (!element || signal.aborted || terminal.includes(element.dataset[key] ?? '')) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      if (!signal.aborted && !terminal.includes(element.dataset[key] ?? '')) return;
      document.removeEventListener(eventName, finish);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    document.addEventListener(eventName, finish);
    signal.addEventListener('abort', finish, { once: true });
    finish();
  });
}

function waitForBackground(isHome: boolean): Promise<boolean> {
  const element = isHome ? document.querySelector<HTMLElement>('[data-home-canvas]') : document.body;
  const value = element?.style.getPropertyValue(isHome ? '--home-background-image' : '--page-bg-image') ?? '';
  const src = value.replace(/^url\(["']?/, '').replace(/["']?\)$/, '').trim();
  if (!src) return Promise.resolve(false);
  return waitForImageSource(new URL(src, location.href).href);
}

function isInFirstView(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || getComputedStyle(element).visibility !== 'visible') return false;
  let left = Math.max(0, rect.left);
  let top = Math.max(0, rect.top);
  let right = Math.min(window.innerWidth, rect.right);
  let bottom = Math.min(window.innerHeight, rect.bottom);
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipsX = /hidden|clip|scroll|auto/.test(style.overflowX);
    const clipsY = /hidden|clip|scroll|auto/.test(style.overflowY);
    if (clipsX || clipsY) {
      const bounds = parent.getBoundingClientRect();
      if (clipsX) { left = Math.max(left, bounds.left); right = Math.min(right, bounds.right); }
      if (clipsY) { top = Math.max(top, bounds.top); bottom = Math.min(bottom, bounds.bottom); }
    }
    if (right <= left || bottom <= top) return false;
  }
  return right > left && bottom > top;
}

// Only components with raster CSS artwork participate. Text nodes, navigation,
// article paragraphs and the loader itself never need a computed-style sweep.
const ARTWORK_SELECTORS = [
  '.tile-texture', '.post-card', '.post-card-clamp',
  '.favorites-machine', '.favorites-machine__frame', '.favorites-reel__item',
  '.favorites-reel__paddle-plate', '.favorites-reel__paddle-screw',
  '.favorites-readout', '.favorites-random',
  '[data-unlock-form]', '[data-unlock-form] input', '[data-unlock-form] button',
  '.guestbook-shell', '.post-comments-shell', '.entry-branch', '.empty-branch',
  '.snippet-card', '.showcase-info-card', '.tool-deck__outline', '.sakana-character',
].join(',');

async function waitForPageArtwork(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  const images = [...document.images].filter((image) =>
    !image.closest('[data-char-rig], [data-character-fallback], [data-twikoo-comments]') &&
    !(image.loading === 'lazy' && image.closest('.prose')) &&
    isInFirstView(image));
  const backgrounds = new Set<string>();
  for (const element of document.querySelectorAll<HTMLElement>(ARTWORK_SELECTORS)) {
    if (!isInFirstView(element)) continue;
    for (const pseudo of [null, '::before', '::after']) {
      const style = getComputedStyle(element, pseudo);
      const value = `${style.backgroundImage} ${style.borderImageSource} ${style.maskImage}`;
      for (const match of value.matchAll(/url\((?:"([^"]*)"|'([^']*)'|([^)]*))\)/g)) {
        const src = (match[1] ?? match[2] ?? match[3]).trim();
        if (src && !src.startsWith('data:')) backgrounds.add(new URL(src, location.href).href);
      }
    }
  }
  const artwork = Promise.all([
    waitForImages(images, undefined, signal),
    ...[...backgrounds].map(waitForImageSource),
  ]);
  let cancel!: () => void;
  const canceled = new Promise<void>((resolve) => { cancel = resolve; });
  signal.addEventListener('abort', cancel, { once: true });
  try { await Promise.race([artwork, canceled]); }
  finally { signal.removeEventListener('abort', cancel); }
}

function getRemainingHomeDeadline(): number {
  const startedAt = Number(document.documentElement.dataset.initialPageLoaderStartedAt);
  if (!Number.isFinite(startedAt)) return HOME_DEADLINE_MS;
  const elapsed = Math.max(0, Date.now() - startedAt);
  return Math.max(0, Math.min(HOME_DEADLINE_MS, HOME_DEADLINE_MS - elapsed));
}

function waitHomeDone(s: State): void {
  cancelHomeWait?.();
  const rig = document.querySelector<HTMLElement>('[data-char-rig]');
  const fallback = document.querySelector<HTMLImageElement>('[data-character-fallback]');
  const player = document.querySelector<HTMLElement>('[data-music-player]');
  const controller = new AbortController();
  let settled = false;
  let guard = 0;
  let failure = 0;
  const dispose = (resetOverlay = false) => {
    if (settled) return;
    settled = true;
    window.clearTimeout(guard);
    window.clearTimeout(failure);
    controller.abort();
    s.progressMotion?.cancel();
    if (resetOverlay) {
      s.finished = true;
      if (activeLoader === s) activeLoader = null;
      delete document.documentElement.dataset.initialPageLoader;
      delete document.documentElement.dataset.initialPageLoaderStartedAt;
      s.el.classList.remove('pl-visible', 'pl-done');
      s.el.innerHTML = '';
    }
    if (cancelHomeWait === dispose) cancelHomeWait = null;
  };
  const finish = () => {
    if (settled) return;
    dispose();
    complete(s);
  };
  const accessoryDeadline = new Promise<void>((resolve) => {
    guard = window.setTimeout(() => {
      if (settled) return;
      resolve();
    }, getRemainingHomeDeadline());
  });
  cancelHomeWait = dispose;
  failure = window.setTimeout(() => {
    if (settled) return;
    // A stalled request is a failure, never permission to show a partial rig.
    if (rig && rig.dataset.characterState !== 'ready') {
      rig.dataset.characterState = 'error';
      document.dispatchEvent(new CustomEvent('hatrix:character-state', { detail: { state: 'error' } }));
    }
    finish();
  }, HOME_READINESS_FAILURE_MS);

  const characterReady = rig?.dataset.characterState === 'ready'
    ? Promise.resolve()
    : fallback
      ? Promise.race([
          waitForImages([fallback], undefined, controller.signal),
          waitForState(rig, 'characterState', ['ready'], 'hatrix:character-state', controller.signal),
        ])
      : waitForState(rig, 'characterState', ['ready', 'error'], 'hatrix:character-state', controller.signal);

  void Promise.all([
    waitForBackground(true),
    document.fonts?.ready ?? Promise.resolve(),
    waitForPageArtwork(controller.signal),
    characterReady,
    Promise.race([
      waitForState(player, 'layoutState', ['ready'], 'hatrix:player-layout-ready', controller.signal),
      accessoryDeadline,
    ]),
  ]).then(finish);
}

// ── 跨事件状态 ────────────────────────────────────────────────────────────────

let pending: State | null = null;
let initialHomeBootstrapped = false;
let pageBackgroundWait = 0;
let pageReadinessController: AbortController | null = null;
const portalArtworkPromises = new WeakMap<HTMLElement, Promise<void>>();

function waitForPortalArtwork(): Promise<void> {
  const portal = document.querySelector<HTMLElement>('[data-friend-portal]');
  if (!portal) return Promise.resolve();
  const existing = portalArtworkPromises.get(portal);
  if (existing) return existing;
  const promise = (async () => {
    const images = [...portal.querySelectorAll<HTMLImageElement>('img')];
    await Promise.all(images.map(async (image) => {
      try {
        await image.decode();
      } catch {
        if (!image.isConnected) return;
        const retry = new URL(image.currentSrc || image.src, location.href);
        retry.searchParams.set('retry', String(Date.now()));
        image.src = retry.href;
        try { await image.decode(); } catch { /* Show an error after both attempts fail. */ }
      }
    }));
    if (images.every((image) => image.naturalWidth > 0) || !portal.isConnected) return;
    portal.dataset.state = 'blocked';
    const message = '传送门图片加载失败，请刷新页面重试';
    const hint = portal.querySelector<HTMLElement>('[data-portal-hint]');
    const status = document.querySelector<HTMLElement>('[data-portal-status]');
    if (hint) hint.textContent = message;
    if (status) status.textContent = message;
  })();
  portalArtworkPromises.set(portal, promise);
  return promise;
}

function waitForLabScene(signal: AbortSignal): Promise<void> {
  if (location.pathname !== '/playground/') return Promise.resolve();
  const canvas = document.querySelector<HTMLCanvasElement>('#scene');
  if (!canvas || canvas.dataset.ready === 'true' || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (canvas.dataset.ready !== 'true') return;
      finish();
    });
    const finish = () => {
      observer.disconnect();
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timeout = window.setTimeout(finish, 8_000);
    signal.addEventListener('abort', finish, { once: true });
    observer.observe(canvas, { attributes: true, attributeFilter: ['data-ready'] });
  });
}

function waitForToolboxCubes(signal: AbortSignal): Promise<void> {
  if (!document.body.classList.contains('software-page')) return Promise.resolve();
  const root = document.querySelector<HTMLElement>('[data-tool-cube]');
  if (!root || !isInFirstView(root) || signal.aborted) return Promise.resolve();
  const settled = () => root.dataset.cubeReady !== undefined
    || root.dataset.cubeError !== undefined
    || root.dataset.cubeUnavailable !== undefined;
  if (settled()) return Promise.resolve();
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => { if (settled()) finish(); });
    const finish = () => {
      observer.disconnect();
      signal.removeEventListener('abort', finish);
      resolve();
    };
    signal.addEventListener('abort', finish, { once: true });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-cube-ready', 'data-cube-error', 'data-cube-unavailable']
    });
    if (settled() || signal.aborted) finish();
  });
}

function waitForProtectedGate(signal: AbortSignal): Promise<void> {
  const gate = document.querySelector<HTMLElement>('[data-protected-gate]');
  if (!gate) return Promise.resolve();
  const key = gate.querySelector<HTMLInputElement>('input[name="key"]');
  const status = gate.querySelector<HTMLElement>('[data-unlock-status]');
  const settled = () => gate.dataset.protectedState === 'ready'
    || key?.disabled === false
    || Boolean(status?.textContent && status.textContent !== '正在验证…');
  if (settled()) return Promise.resolve();
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => { if (settled()) finish(); });
    const finish = () => {
      observer.disconnect();
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timeout = window.setTimeout(finish, 10_000);
    signal.addEventListener('abort', finish, { once: true });
    observer.observe(gate, { attributes: true, childList: true, characterData: true, subtree: true });
    if (settled() || signal.aborted) finish();
  });
}

function waitPageBackgroundDone(s: State, background: Promise<boolean>): void {
  const wait = ++pageBackgroundWait;
  pageReadinessController?.abort();
  const controller = new AbortController();
  pageReadinessController = controller;
  fakeProgress(s, 85);
  const portalArtwork = document.body.classList.contains('friends-page')
    ? waitForPortalArtwork()
    : Promise.resolve();
  const gate = document.querySelector<HTMLElement>('[data-protected-gate]');
  const gateWasLocked = gate && gate.dataset.protectedState !== 'ready';
  const gateReady = waitForProtectedGate(controller.signal).then(async () => {
    // Automatic unlocking inserts a different first screen. Wait for that artwork
    // without serializing every ordinary page behind all scene dependencies.
    if (gateWasLocked && gate.isConnected && gate.dataset.protectedState === 'ready') {
      await waitForPageArtwork(controller.signal);
    }
  });
  const readiness = Promise.all([
    background,
    portalArtwork,
    document.fonts?.ready ?? Promise.resolve(),
    waitForPageArtwork(controller.signal),
    waitForLabScene(controller.signal),
    waitForToolboxCubes(controller.signal),
    gateReady,
  ]);
  let deadline = 0;
  const failure = new Promise<void>((resolve) => {
    deadline = window.setTimeout(resolve, PAGE_READINESS_FAILURE_MS);
  });
  const canceled = new Promise<void>((resolve) => {
    controller.signal.addEventListener('abort', () => resolve(), { once: true });
  });
  void Promise.race([readiness, failure, canceled]).then(() => {
    window.clearTimeout(deadline);
    controller.abort();
    if (wait === pageBackgroundWait) complete(s);
    if (pageReadinessController === controller) pageReadinessController = null;
  });
}

/** 从 bfcache 恢复旧文档时清理已离开的导航。 */
function drainPending(): void {
  if (pending) {
    const s = pending;
    pending = null;
    complete(s);
  }
}

// ── before-preparation：VT 导航开始 ─────────────────────────────────────────

document.addEventListener('astro:before-preparation', (raw) => {
  const event = raw as unknown as { to?: URL; loader?: () => Promise<void>; signal?: AbortSignal };
  const to = event.to;
  const replacesOverlay = !!to && to.pathname !== location.pathname && isSameOriginPage(to);
  cancelHomeWait?.(!replacesOverlay);
  pageReadinessController?.abort();
  if (!to || !replacesOverlay) return;
  const s = showLoader('transition');
  if (!s) return;
  pageBackgroundWait += 1;
  pending = s;
  event.signal?.addEventListener('abort', () => {
    window.setTimeout(() => {
      if (pending !== s) return;
      pending = null;
      complete(s);
    }, 0);
  }, { once: true });
  if (event.loader) {
    const load = event.loader;
    const closed = waitForShutterClose(s);
    event.loader = async () => {
      try {
        await Promise.all([load(), closed]);
      } catch (error) {
        if (pending === s) pending = null;
        complete(s);
        throw error;
      }
    };
  }
});

document.addEventListener('astro:before-swap', (raw) => {
  const next = (raw as unknown as { newDocument?: Document }).newDocument;
  if (next?.body.style.getPropertyValue('--page-bg-image')) {
    next.documentElement.dataset.pageBackground = 'loading';
  }
  initialHomeBootstrapped = false;
  cancelHomeWait?.();
});
window.addEventListener('pagehide', () => cancelHomeWait?.(true));

// ── page-load：页面激活 ──────────────────────────────────────────────────────

function onPageLoad(): void {
  const isHome = document.documentElement.dataset.pageKind === 'home';
  const body = document.body;
  const background = !isHome
    ? waitForBackground(false).then((ready) => {
        if (ready && document.body === body) delete document.documentElement.dataset.pageBackground;
        return ready;
      })
    : null;

  if (pending) {
    // VT 导航完成，消费 pending
    const s = pending;
    pending = null;
    if (isHome) { waitHomeDone(s); } else { waitPageBackgroundDone(s, background!); }
    return;
  }

  // 首帧遮罩已独立超时，说明客户端模块加载过慢或刚从失败中恢复。
  // 此时保留降级后的可见页面，不能再把遮罩盖回去。
  if (document.documentElement.dataset.initialPageLoader === 'expired') {
    delete document.documentElement.dataset.initialPageLoader;
    delete document.documentElement.dataset.initialPageLoaderStartedAt;
    return;
  }

  // 硬导航由 head 内联标记触发；客户端导航只消费上面的 pending。
  if (document.documentElement.dataset.initialPageLoader !== 'visible') return;

  const s = showLoader();
  if (!s) return;

  if (isHome) {
    fakeProgress(s, 85);
    waitHomeDone(s);
  } else {
    waitPageBackgroundDone(s, background!);
  }
}

function bootstrapInitialHome(): void {
  if (document.documentElement.dataset.pageKind !== 'home') return;
  initialHomeBootstrapped = true;
  onPageLoad();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapInitialHome, { once: true });
} else {
  bootstrapInitialHome();
}
document.addEventListener('astro:page-load', () => {
  if (initialHomeBootstrapped) {
    initialHomeBootstrapped = false;
    return;
  }
  onPageLoad();
  void waitForPortalArtwork();
});

// ── 切换标签页时保留导航状态 ──────────────────────────────────────────────

// 切换标签页不会中断导航，不能借此清掉 pending 或提前露出旧页面。
// 后台只让动画到位，导航仍由 page-load / abort / error 结算。
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || activeLoader?.mode !== 'transition') return;
  if (activeLoader.finished) activeLoader.cleanup?.();
  else activeLoader.shutterMotion?.complete();
});
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
motionPreference.addEventListener('change', () => {
  if (!motionPreference.matches || activeLoader?.mode !== 'transition') return;
  if (activeLoader.finished) activeLoader.cleanup?.();
  else activeLoader.shutterMotion?.complete();
});
window.addEventListener('pageshow', (e) => {
  // bfcache 恢复时 e.persisted === true
  if (e.persisted) drainPending();
});
