import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { initializeMusicPlayer } from '../../src/scripts/music-player';

const motion = vi.hoisted(() => ({ animateCalls: 0, timelineCalls: 0, cancellations: 0 }));
vi.mock('animejs', () => ({
  animate: (target: { level: number }, options: { level: number; duration: number; onUpdate: () => void; onComplete: () => void }) => {
    motion.animateCalls += 1;
    const start = target.level;
    let elapsed = 0;
    const timer = setInterval(() => {
      elapsed = Math.min(options.duration, elapsed + 20);
      target.level = start + (options.level - start) * elapsed / options.duration;
      options.onUpdate();
      if (elapsed === options.duration) {
        clearInterval(timer);
        options.onComplete();
      }
    }, 20);
    return { cancel: () => { motion.cancellations += 1; clearInterval(timer); } };
  },
  createTimeline: () => {
    motion.timelineCalls += 1;
    const timers: ReturnType<typeof setTimeout>[] = [];
    return {
      add() { return this; },
      call(callback: () => void, at: number) { timers.push(setTimeout(callback, at)); return this; },
      cancel() { motion.cancellations += 1; timers.forEach(clearTimeout); },
    };
  },
}));

class PlayerElement extends EventTarget {
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  inert = false;
  disabled = false;
  textContent = '';
  offsetWidth = 380;
  controls = new Map<string, PlayerElement>();
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  querySelector(selector: string) { return this.controls.get(selector) ?? null; }
  closest() { return null; }
}

function playerFixture(pathname: string) {
  const player = new PlayerElement();
  const panel = new PlayerElement();
  const toggle = new PlayerElement();
  const main = new PlayerElement();
  const record = new PlayerElement();
  const track = new PlayerElement();
  player.controls.set('[data-player-toggle]', toggle);
  player.controls.set('[data-player-main]', main);
  player.controls.set('[data-player-record]', record);
  player.controls.set('[data-player-track]', track);
  const location = { pathname };
  const root = Object.assign(new EventTarget(), {
    querySelector: (selector: string) => {
      if (selector === '[data-music-player]') return player;
      if (selector === '[data-home-panel="music"]') return panel;
      return null;
    },
    defaultView: Object.assign(new EventTarget(), { location }),
  }) as unknown as Document;
  return { player, panel, toggle, main, record, track, location, root };
}

describe('music player', () => {
  beforeEach(() => {
    motion.animateCalls = 0;
    motion.timelineCalls = 0;
    motion.cancellations = 0;
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
    vi.stubGlobal('Audio', vi.fn());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders only the tactile turntable and its hover track label', async () => {
    const source = await readFile('src/components/MusicPlayer.astro', 'utf8');
    expect(source).toContain('data-player-record');
    expect(source).toContain('data-player-track');
    expect(source).toContain('data-turntable-record');
    expect(source).toContain('data-turntable-tonearm');
    expect(source).toContain('viewBox="0 0 376 289"');
    expect(source).not.toContain('scaleY(');
    expect(source).not.toContain('dust-cover');
    expect(source).toContain('prefers-reduced-motion');
    for (const removed of ['data-player-prev', 'data-player-play', 'data-player-next', 'data-player-volume', 'data-player-progress', 'data-player-current-time', 'data-player-duration', 'data-player-title', 'data-player-artist']) {
      expect(source).not.toContain(removed);
    }
    expect(source).toContain("data-layout-state={mode === 'home' ? 'pending' : 'ready'}");
    expect(source).not.toContain('data-player-mode');
    expect(source).not.toContain('mode-button');
  });

  it('uses shuffled rounds like home quotes and starts each loaded track from the beginning', async () => {
    const source = await readFile('src/scripts/music-player.ts', 'utf8');
    expect(source).toContain('shuffleQuoteOrder');
    expect(source).toContain('audio = new Audio()');
  });

  it('does not construct Audio for an empty playlist', () => {
    const { root } = playerFixture('/about/');
    expect(initializeMusicPlayer([], root)).toBeUndefined();
    expect(Audio).not.toHaveBeenCalled();
  });

  it('does not request the selected song until playback starts', () => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      preload = '';
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load = vi.fn();
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, record } = playerFixture('/');
    const playerAudio = initializeMusicPlayer([{ id: 'one', title: 'One', artist: 'Artist', src: '/one.mp3' }], root)!;

    expect(playerAudio.preload).toBe('none');
    expect(playerAudio.src).toBe('');
    expect(playerAudio.load).not.toHaveBeenCalled();
    record.dispatchEvent(new Event('click'));
    vi.advanceTimersByTime(350);
    expect(playerAudio.preload).toBe('auto');
    expect(playerAudio.src).toBe('/one.mp3');
    expect(playerAudio.load).toHaveBeenCalledOnce();
  });

  it('shows buffering during a playback gap and restores the track when audio resumes', () => {
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record, track } = playerFixture('/');
    const playerAudio = initializeMusicPlayer([{ id: 'one', title: 'One', artist: 'Artist', src: '/one.mp3' }], root)!;

    void playerAudio.play();
    playerAudio.dispatchEvent(new Event('waiting'));
    expect(player.dataset.playbackState).toBe('buffering');
    expect(record.attributes.get('aria-pressed')).toBe('true');
    expect(track.textContent).toBe('正在缓冲 · One-Artist');

    playerAudio.dispatchEvent(new Event('playing'));
    expect(player.dataset.playbackState).toBe('playing');
    expect(track.textContent).toBe('One-Artist');
  });

  it('clears a stale load failure when audio starts playing again', () => {
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, track } = playerFixture('/');
    const playerAudio = initializeMusicPlayer([{ id: 'one', title: 'One', artist: 'Artist', src: '/one.mp3' }], root)!;

    playerAudio.dispatchEvent(new Event('error'));
    expect(track.textContent).toBe('音频无法加载');

    playerAudio.dispatchEvent(new Event('playing'));
    expect(player.dataset.playbackState).toBe('playing');
    expect(track.textContent).toBe('One-Artist');
  });

  it('starts with the arm lifted, toggles on a single record click, and shows one track label', () => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record, track } = playerFixture('/');
    initializeMusicPlayer([{ id: 'one', title: '其实', artist: '薛之谦', src: '/one.mp3' }], root);

    expect(player.dataset.playbackState).toBe('paused');
    expect(track.textContent).toBe('其实-薛之谦');
    record.dispatchEvent(new Event('click'));
    expect(player.dataset.playbackState).toBe('paused');
    vi.advanceTimersByTime(350);
    expect(player.dataset.playbackState).toBe('playing');
    expect(record.attributes.get('aria-pressed')).toBe('true');
    record.dispatchEvent(new Event('click'));
    vi.advanceTimersByTime(350);
    expect(player.dataset.playbackState).toBe('playing');
    vi.advanceTimersByTime(320);
    expect(player.dataset.playbackState).toBe('paused');
    expect(record.attributes.get('aria-pressed')).toBe('false');
  });

  it('starts fading on the pause click and stays silent until the next play', () => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record } = playerFixture('/');
    const playerAudio = initializeMusicPlayer([{ id: 'one', title: 'One', artist: 'Artist', src: '/one.mp3' }], root)!;

    record.dispatchEvent(new Event('click'));
    vi.advanceTimersByTime(350);
    record.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
    vi.advanceTimersByTime(40);
    expect(playerAudio.volume).toBeLessThan(0.7);
    expect(playerAudio.paused).toBe(false);
    vi.advanceTimersByTime(240);
    expect(playerAudio.volume).toBeGreaterThan(0);
    expect(playerAudio.volume).toBeLessThan(0.7);
    expect(playerAudio.paused).toBe(false);
    vi.advanceTimersByTime(250);
    expect(playerAudio.paused).toBe(true);
    expect(playerAudio.volume).toBe(0);
    expect(player.dataset.playbackState).toBe('paused');
    record.dispatchEvent(new Event('click'));
    vi.advanceTimersByTime(350);
    expect(playerAudio.volume).toBe(0.7);
    expect(playerAudio.paused).toBe(false);
  });

  it('cancels a pending pause fade when the record is clicked again', () => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record } = playerFixture('/');
    const playerAudio = initializeMusicPlayer([{ id: 'one', title: 'One', artist: 'Artist', src: '/one.mp3' }], root)!;

    record.dispatchEvent(new Event('click'));
    vi.advanceTimersByTime(350);
    record.dispatchEvent(new Event('click'));
    vi.advanceTimersByTime(440);
    expect(playerAudio.volume).toBeLessThan(0.7);
    record.dispatchEvent(new Event('click'));
    expect(playerAudio.volume).toBe(0.7);
    vi.advanceTimersByTime(400);
    expect(playerAudio.paused).toBe(false);
    expect(player.dataset.playbackState).toBe('playing');
    expect(motion.animateCalls).toBe(1);
    expect(motion.cancellations).toBeGreaterThan(0);
  });

  it('finishes a pending pause fade when the document becomes hidden', () => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record } = playerFixture('/');
    const playerAudio = initializeMusicPlayer([{ id: 'one', title: 'One', artist: 'Artist', src: '/one.mp3' }], root)!;

    record.dispatchEvent(Object.assign(new Event('click'), { detail: 0 }));
    record.dispatchEvent(Object.assign(new Event('click'), { detail: 0 }));
    vi.advanceTimersByTime(140);
    expect(playerAudio.paused).toBe(false);
    Object.defineProperty(root, 'hidden', { value: true });
    root.dispatchEvent(new Event('visibilitychange'));

    expect(playerAudio.paused).toBe(true);
    expect(playerAudio.volume).toBe(0);
    expect(player.dataset.playbackState).toBe('paused');
    vi.advanceTimersByTime(600);
    expect(playerAudio.paused).toBe(true);
  });

  it.each([0, 440])('finishes a record swap at %ims when the document becomes hidden', (elapsed) => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      playCalls = 0;
      load() {}
      play() { this.playCalls += 1; this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record, track } = playerFixture('/');
    const playerAudio = initializeMusicPlayer([
      { id: 'a', title: 'A', artist: 'Artist', src: '/a.mp3' },
      { id: 'b', title: 'B', artist: 'Artist', src: '/b.mp3' },
    ], root)! as unknown as TestAudio;

    record.dispatchEvent(Object.assign(new Event('click'), { detail: 2 }));
    expect(record.disabled).toBe(true);
    vi.advanceTimersByTime(elapsed);
    Object.defineProperty(root, 'hidden', { value: true });
    root.dispatchEvent(new Event('visibilitychange'));

    expect(track.textContent).toBe('B-Artist');
    expect(playerAudio.src).toBe('/b.mp3');
    expect(playerAudio.paused).toBe(false);
    expect(playerAudio.playCalls).toBe(1);
    expect(record.disabled).toBe(false);
    expect(player.dataset.recordSwap).toBeUndefined();
    vi.advanceTimersByTime(800);
    expect(playerAudio.playCalls).toBe(1);
  });

  it.each(['/', '/about/'])('keeps advancing ended tracks while %s stays in the background', (pathname) => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record, toggle, track } = playerFixture(pathname);
    const playerAudio = initializeMusicPlayer([
      { id: 'a', title: 'A', artist: 'Artist', src: '/a.mp3' },
      { id: 'b', title: 'B', artist: 'Artist', src: '/b.mp3' },
    ], root)!;
    if (pathname !== '/') toggle.dispatchEvent(new Event('click'));
    expect(player.dataset.uiState).toBe('expanded');
    record.dispatchEvent(Object.assign(new Event('click'), { detail: 0 }));
    expect(playerAudio.paused).toBe(false);

    Object.defineProperty(root, 'hidden', { value: true, writable: true });
    root.dispatchEvent(new Event('visibilitychange'));
    expect(playerAudio.paused).toBe(false);

    for (const next of ['b', 'a', 'b', 'a']) {
      Object.assign(playerAudio, { paused: true, currentTime: 120 });
      playerAudio.dispatchEvent(new Event('ended'));

      expect(playerAudio.src).toBe(`/${next}.mp3`);
      expect(playerAudio.currentTime).toBe(0);
      expect(playerAudio.paused).toBe(false);
      expect(playerAudio.volume).toBe(0.7);
      expect(player.dataset.playbackState).toBe('playing');
      expect(track.textContent).toBe(`${next.toUpperCase()}-Artist`);
      expect(record.disabled).toBe(false);
      expect(record.attributes.get('aria-pressed')).toBe('true');
      expect(player.dataset.recordSwap).toBeUndefined();
    }

    Object.assign(root, { hidden: false });
    root.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(800);
    expect(playerAudio.src).toBe('/a.mp3');
    expect(playerAudio.paused).toBe(false);
  });

  it('completes an active swap when reduced motion is enabled', () => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      playCalls = 0;
      load() {}
      play() { this.playCalls += 1; this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record, track } = playerFixture('/');
    const assembly = new PlayerElement();
    player.controls.set('[data-player-record-assembly]', assembly);
    const reduced = Object.assign(new EventTarget(), { matches: false });
    Object.assign(root.defaultView!, { matchMedia: () => reduced });
    const playerAudio = initializeMusicPlayer([
      { id: 'a', title: 'A', artist: 'Artist', src: '/a.mp3' },
      { id: 'b', title: 'B', artist: 'Artist', src: '/b.mp3' },
    ], root)! as unknown as TestAudio;

    record.dispatchEvent(Object.assign(new Event('click'), { detail: 2 }));
    vi.advanceTimersByTime(220);
    assembly.style.transform = 'translateX(-20%)';
    assembly.style.opacity = '0.4';
    expect(record.disabled).toBe(true);
    reduced.matches = true;
    reduced.dispatchEvent(new Event('change'));

    expect(track.textContent).toBe('B-Artist');
    expect(playerAudio.src).toBe('/b.mp3');
    expect(playerAudio.playCalls).toBe(1);
    expect(record.disabled).toBe(false);
    expect(player.dataset.recordSwap).toBeUndefined();
    expect(assembly.style.transform).toBe('');
    expect(assembly.style.opacity).toBe('');
    vi.advanceTimersByTime(800);
    expect(playerAudio.playCalls).toBe(1);
  });

  it('finishes a pending pause fade when reduced motion is enabled', () => {
    vi.useFakeTimers();
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record } = playerFixture('/');
    const reduced = Object.assign(new EventTarget(), { matches: false });
    Object.assign(root.defaultView!, { matchMedia: () => reduced });
    const playerAudio = initializeMusicPlayer([{ id: 'one', title: 'One', artist: 'Artist', src: '/one.mp3' }], root)!;

    record.dispatchEvent(Object.assign(new Event('click'), { detail: 0 }));
    record.dispatchEvent(Object.assign(new Event('click'), { detail: 0 }));
    vi.advanceTimersByTime(140);
    expect(playerAudio.paused).toBe(false);
    reduced.matches = true;
    reduced.dispatchEvent(new Event('change'));

    expect(playerAudio.paused).toBe(true);
    expect(playerAudio.volume).toBe(0);
    expect(player.dataset.playbackState).toBe('paused');
  });

  it('double clicking skips the pending toggle and draws each remaining track before reshuffling', () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    class TestAudio extends EventTarget {
      paused = true;
      currentTime = 0;
      volume = 0.7;
      src = '';
      load() {}
      play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
      pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, player, record, track } = playerFixture('/');
    const playerAudio = initializeMusicPlayer([
      { id: 'a', title: 'A', artist: '甲', src: '/a.mp3' },
      { id: 'b', title: 'B', artist: '乙', src: '/b.mp3' },
      { id: 'c', title: 'C', artist: '丙', src: '/c.mp3' },
    ], root);

    const doubleClick = () => {
      const previousTrack = track.textContent;
      record.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
      record.dispatchEvent(Object.assign(new Event('click'), { detail: 2 }));
      expect(player.dataset.playbackState).toBe('changing');
      expect(player.dataset.recordSwap).toBe('true');
      expect(record.disabled).toBe(true);
      expect(track.textContent).toBe(previousTrack);
      vi.advanceTimersByTime(440);
      expect(track.textContent).not.toBe(previousTrack);
      expect(player.dataset.playbackState).toBe('changing');
      vi.advanceTimersByTime(280);
      expect(player.dataset.playbackState).toBe('playing');
      expect(player.dataset.recordSwap).toBeUndefined();
      expect(record.disabled).toBe(false);
    };
    playerAudio!.currentTime = 42;
    doubleClick();
    expect(playerAudio!.currentTime).toBe(0);
    expect(track.textContent).toBe('B-乙');
    expect(player.dataset.playbackState).toBe('playing');
    doubleClick();
    expect(track.textContent).toBe('C-丙');
    doubleClick();
    expect(track.textContent).toBe('A-甲');
    record.dispatchEvent(Object.assign(new Event('click'), { detail: 2 }));
    expect(player.dataset.playbackState).toBe('changing');
    vi.advanceTimersByTime(720);
    expect(track.textContent).toBe('B-乙');
    expect(Audio).toHaveBeenCalledTimes(1);
  });

  it('hides pending players before their persisted display mode changes', async () => {
    const source = await readFile('src/components/MusicPlayer.astro', 'utf8');
    expect(source.match(/\.music-player\[data-layout-state='pending'\]\s*\{\s*visibility: hidden;\s*transition: none;/)).not.toBeNull();
    expect(source).not.toContain(".music-player[data-display-mode='home'][data-layout-state='pending']");
  });

  it('hides the home player until the final panel geometry is committed', () => {
    const { root, player, panel } = playerFixture('/');
    panel.style.left = '12px';
    panel.style.top = '785px';
    panel.style.transform = 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,12,785,0,1)';
    let committed = false;
    Object.defineProperty(player, 'offsetWidth', {
      get() {
        expect(player.dataset.layoutState).toBe('pending');
        expect(player.style.left).toBe(panel.style.left);
        expect(player.style.top).toBe(panel.style.top);
        expect(player.style.transform).toBe(panel.style.transform);
        committed = true;
        return 380;
      },
    });
    const ready = vi.fn(() => {
      expect(committed).toBe(true);
      expect(player.dataset.layoutState).toBe('ready');
    });
    root.addEventListener('hatrix:player-layout-ready', ready);

    initializeMusicPlayer([], root);

    expect(committed).toBe(true);
    expect(player.dataset.layoutState).toBe('ready');
    expect(player.style.transformOrigin).toBe('0 0');
    expect(ready).toHaveBeenCalledOnce();
  });

  it('keeps the home player pending without a layout panel', () => {
    const { root, player } = playerFixture('/');
    root.querySelector = ((selector: string) => selector === '[data-music-player]' ? player : null) as Document['querySelector'];
    const ready = vi.fn();
    root.addEventListener('hatrix:player-layout-ready', ready);

    initializeMusicPlayer([], root);

    expect(player.dataset.layoutState).toBe('pending');
    expect(ready).not.toHaveBeenCalled();
    expect(Audio).not.toHaveBeenCalled();
  });

  it('clears persisted home geometry before marking the dock ready', () => {
    const { root, player } = playerFixture('/about/');
    player.dataset.layoutState = 'pending';
    Object.assign(player.style, { left: '12px', top: '785px', transform: 'matrix3d(...)', transformOrigin: '0 0' });

    initializeMusicPlayer([], root);

    expect(player.dataset.layoutState).toBe('ready');
    expect(player.dataset.displayMode).toBe('dock');
    expect(player.style).toEqual({ left: '', top: '', transform: '', transformOrigin: '' });
  });

  it('starts every non-home player collapsed and exposes it through the record toggle', () => {
    const { root, player, toggle, main } = playerFixture('/blog/');
    initializeMusicPlayer([], root);
    expect(player.dataset.uiState).toBe('collapsed');
    expect(main.inert).toBe(true);
    toggle.dispatchEvent(new Event('click'));
    expect(player.dataset.uiState).toBe('expanded');
    expect(toggle.attributes.get('aria-expanded')).toBe('true');
    expect(main.inert).toBe(false);
    player.dispatchEvent(new Event('click'));
    expect(player.dataset.uiState).toBe('collapsed');
  });

  it('adapts the persisted player between home and dock without rebinding', () => {
    const { root, player, toggle, location } = playerFixture('/');
    initializeMusicPlayer([], root);
    expect(player.dataset.uiState).toBe('expanded');
    expect(player.dataset.displayMode).toBe('home');
    player.dispatchEvent(new Event('click'));
    toggle.dispatchEvent(new Event('click'));
    expect(player.dataset.uiState).toBe('expanded');

    location.pathname = '/about/';
    initializeMusicPlayer([], root);
    expect(player.dataset.displayMode).toBe('dock');
    expect(player.dataset.uiState).toBe('collapsed');
    toggle.dispatchEvent(new Event('click'));
    expect(player.dataset.uiState).toBe('expanded');

    location.pathname = '/';
    initializeMusicPlayer([], root);
    expect(player.dataset.displayMode).toBe('home');
    expect(player.dataset.uiState).toBe('expanded');
    expect(Audio).not.toHaveBeenCalled();
  });

  it('only hides a confirmed home swap and restores its layout before page-load', async () => {
    const { root, player, panel, location } = playerFixture('/about/');
    player.dataset.bound = 'true';
    panel.style.left = '12px';
    panel.style.top = '785px';
    vi.stubGlobal('document', root);
    vi.stubGlobal('window', root.defaultView);
    vi.resetModules();
    await import('../../src/scripts/music-player');

    root.dispatchEvent(Object.assign(new Event('astro:before-preparation'), { to: new URL('https://hatrix.site/') }));
    expect(player.attributes.get('data-layout-state')).toBeUndefined();
    expect(player.dataset.layoutState).toBe('ready');
    root.dispatchEvent(Object.assign(new Event('astro:before-swap'), { to: new URL('https://hatrix.site/blog/') }));
    expect(player.attributes.get('data-layout-state')).toBeUndefined();
    root.dispatchEvent(Object.assign(new Event('astro:before-swap'), { to: new URL('https://hatrix.site/') }));
    expect(player.attributes.get('data-layout-state')).toBe('pending');

    location.pathname = '/';
    root.dispatchEvent(new Event('astro:after-swap'));
    expect(player.dataset.displayMode).toBe('home');
    expect(player.dataset.layoutState).toBe('ready');
    expect(player.style.left).toBe(panel.style.left);
    expect(player.style.top).toBe(panel.style.top);
    root.dispatchEvent(new Event('astro:page-load'));
    expect(player.dataset.layoutState).toBe('ready');
    expect(Audio).not.toHaveBeenCalled();
  });

  it('restores the current-path player layout on persisted pageshow', async () => {
    const { root, player } = playerFixture('/about/');
    player.dataset.bound = 'true';
    vi.stubGlobal('document', root);
    vi.stubGlobal('window', root.defaultView);
    vi.resetModules();
    await import('../../src/scripts/music-player');
    player.dataset.layoutState = 'pending';
    player.dataset.displayMode = 'home';
    player.style.left = '12px';

    root.defaultView!.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));

    expect(player.dataset.layoutState).toBe('ready');
    expect(player.dataset.displayMode).toBe('dock');
    expect(player.style.left).toBe('');
    expect(Audio).not.toHaveBeenCalled();
  });

  it('restarts playback progress on cached-page reentry but keeps it during site navigation', async () => {
    class TestAudio extends EventTarget {
      volume = 0.7;
      currentTime = 0;
      paused = true;
      src = '';
      load() {}
      pause() { this.paused = true; }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const { root, location } = playerFixture('/');
    vi.stubGlobal('document', root);
    vi.stubGlobal('window', root.defaultView);
    vi.resetModules();
    await import('../../src/scripts/music-player');
    const playerAudio = vi.mocked(Audio).mock.results[0]!.value as TestAudio;
    expect(playerAudio.currentTime).toBe(0);

    playerAudio.currentTime = 42;
    location.pathname = '/about/';
    root.dispatchEvent(new Event('astro:after-swap'));
    expect(playerAudio.currentTime).toBe(42);

    root.defaultView!.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(playerAudio.currentTime).toBe(0);
  });

  it('retains the same Audio instance and track position across home and dock navigation', () => {
    class TestAudio extends EventTarget {
      volume = 0.7;
      currentTime = 0;
      duration = 120;
      paused = true;
      src = '';
      load() {}
      pause() { this.paused = true; }
    }
    vi.stubGlobal('Audio', vi.fn(function () { return new TestAudio(); }));
    const tracks = [{ id: 'track', title: 'Track', artist: 'Artist', src: '/track.mp3' }];
    const { root, player, location } = playerFixture('/');
    const initialAudio = initializeMusicPlayer(tracks, root)!;
    initialAudio.currentTime = 42;

    location.pathname = '/about/';
    expect(initializeMusicPlayer(tracks, root)).toBe(initialAudio);
    expect(player.dataset.uiState).toBe('collapsed');
    location.pathname = '/';
    expect(initializeMusicPlayer(tracks, root)).toBe(initialAudio);
    expect(initialAudio.currentTime).toBe(42);
    expect(Audio).toHaveBeenCalledOnce();
  });
});
