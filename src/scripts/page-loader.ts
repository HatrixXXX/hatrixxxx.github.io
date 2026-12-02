import { waitForImageSource } from '@/lib/image-readiness';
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
 * 所有页面只等待字体和背景解码，最多 1200ms 后释放遮罩。
 */

const SHUTTER_CLOSE_FALLBACK_MS = 540;
const PAGE_READINESS_CAP_MS = 1200;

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
function fakeProgress(s: State, target: number, ms = 1200): void {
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
    s.el.classList.remove('pl-visible', 'pl-done', 'pl-transition', 'pl-closed');
    s.el.innerHTML = '';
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

// ── Background/font gate and progressive images ─────────────────────────────

let pending: State | null = null;
let cancelReadiness: (() => void) | undefined;
let cancelImageReveal: (() => void) | undefined;

function waitForBackground(isHome: boolean): Promise<boolean> {
  const element = isHome ? document.querySelector<HTMLElement>('[data-home-canvas]') : document.body;
  const value = element?.style.getPropertyValue(isHome ? '--home-background-image' : '--page-bg-image') ?? '';
  const src = value.replace(/^url\(["']?/, '').replace(/["']?\)$/, '').trim();
  if (!src) return Promise.resolve(false);
  return waitForImageSource(new URL(src, location.href).href);
}

function revealPendingImages(): void {
  cancelImageReveal?.();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (motion.matches) return;
  const cleanups = new Set<() => void>();
  const cancel = () => {
    cleanups.forEach((cleanup) => cleanup());
    motion.removeEventListener('change', onMotionChange);
    if (cancelImageReveal === cancel) cancelImageReveal = undefined;
  };
  const onMotionChange = () => { if (motion.matches) cancel(); };
  cancelImageReveal = cancel;
  motion.addEventListener('change', onMotionChange);

  for (const image of document.querySelectorAll<HTMLImageElement>('main img')) {
    if (image.complete || image.style.opacity || image.closest(
      '[data-char-rig], [data-character-fallback], [data-home-character], .pswp, [data-twikoo-comments], .twikoo, [data-image-reveal="off"]',
    )) continue;
    const style = getComputedStyle(image);
    const ownsOpacity = /(?:opacity|all)/.test(style.transitionProperty)
      && style.transitionDuration.split(',').some((value) => parseFloat(value) > 0);
    if (style.opacity !== '1' || style.animationName !== 'none' || ownsOpacity || image.getAnimations().length) continue;

    let animation: Animation | undefined;
    let fadeTimeout = 0;
    const cleanup = () => {
      window.clearTimeout(timeout);
      window.clearTimeout(fadeTimeout);
      image.removeEventListener('load', onLoad);
      image.removeEventListener('error', cleanup);
      image.style.removeProperty('opacity');
      animation?.cancel();
      cleanups.delete(cleanup);
      if (!cleanups.size) cancel();
    };
    const onLoad = () => {
      image.style.removeProperty('opacity');
      if (!motion.matches && image.naturalWidth > 0 && image.isConnected) {
        animation = image.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
        // Always remove temporary handling, even if animation events are lost.
        fadeTimeout = window.setTimeout(cleanup, 240);
      } else cleanup();
    };
    const timeout = window.setTimeout(cleanup, 4000);
    cleanups.add(cleanup);
    image.addEventListener('load', onLoad, { once: true });
    image.addEventListener('error', cleanup, { once: true });
    image.style.opacity = '0';
    if (image.complete) onLoad();
  }
  if (!cleanups.size) cancel();
}

function waitForPageReady(s: State, background: Promise<boolean>): void {
  cancelReadiness?.();
  let settled = false;
  let progressTimer = 0;
  const cancel = () => {
    settled = true;
    window.clearTimeout(deadline);
    window.clearTimeout(progressTimer);
    if (cancelReadiness === cancel) cancelReadiness = undefined;
  };
  const finish = () => {
    if (settled) return;
    cancel();
    if (activeLoader !== s) return;
    delete document.documentElement.dataset.pageBackground;
    revealPendingImages();
    complete(s);
  };
  const deadline = window.setTimeout(finish, PAGE_READINESS_CAP_MS);
  cancelReadiness = cancel;
  fakeProgress(s, 100, PAGE_READINESS_CAP_MS);
  void Promise.all([background, document.fonts.ready.catch(() => undefined)]).then(() => {
    if (settled) return;
    // Finish the ring quickly when the real gate wins, within the same hard cap.
    fakeProgress(s, 100, 100);
    progressTimer = window.setTimeout(finish, 100);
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
  if (!to || !replacesOverlay) return;
  cancelReadiness?.();
  const s = showLoader('transition');
  if (!s) return;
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
  cancelReadiness?.();
  cancelImageReveal?.();
  if (!pending && activeLoader) complete(activeLoader);
});
window.addEventListener('pagehide', () => {
  cancelReadiness?.();
  cancelImageReveal?.();
  if (activeLoader) complete(activeLoader);
});

// ── page-load：页面激活 ──────────────────────────────────────────────────────

function onPageLoad(): void {
  scheduleShutterWarmup();
  const isHome = document.documentElement.dataset.pageKind === 'home';
  const body = document.body;
  const background = waitForBackground(isHome).then((ready) => {
    if (document.body === body) delete document.documentElement.dataset.pageBackground;
    return ready;
  });

  if (pending) {
    const s = pending;
    pending = null;
    waitForPageReady(s, background);
    return;
  }

  // A late client module must not cover a page already released by the head safety net.
  if (document.documentElement.dataset.initialPageLoader === 'expired') {
    delete document.documentElement.dataset.initialPageLoader;
    delete document.documentElement.dataset.pageBackground;
    revealPendingImages();
    return;
  }

  if (document.documentElement.dataset.initialPageLoader !== 'visible') {
    delete document.documentElement.dataset.pageBackground;
    revealPendingImages();
    return;
  }
  const s = showLoader();
  if (s) waitForPageReady(s, background);
}

document.addEventListener('astro:page-load', onPageLoad);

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
