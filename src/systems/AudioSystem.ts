import { EraId, GameSettings } from '../types/game';
import { createSeededRandom } from '../utils/random';

type TrackKey = 'street' | 'cosmic';

interface TrackEntry {
  key: TrackKey;
  url: string;
  buffer: AudioBuffer | null;
  isProcedural: boolean;
  mp3Loaded: boolean;
  source: AudioBufferSourceNode | null;
  gain: GainNode | null;
  stopTimer: number | null;
}

const TRACK_URLS: Record<TrackKey, string> = {
  street: './assets/audio/bgm_street.mp3',
  cosmic: './assets/audio/bgm_cosmic.mp3',
};

const DEFAULT_SETTINGS: GameSettings = {
  bgmEnabled: true,
  sfxEnabled: true,
  bgmVolume: 0.45,
  sfxVolume: 0.7,
  reducedMotion: false,
};

export interface AudioDiagnostics {
  unlocked: boolean;
  bgmLoaded: string[];
  activeTrack: string | null;
  unlockedAtMs: number | null;
  firstBgmStartedAtMs: number | null;
  firstTapToBgmMs: number | null;
}

export class AudioSystem {
  private readonly rng = createSeededRandom(1337);
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private bgmDuckGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private era: EraId = 1;
  private paused = false;
  private tabHidden = typeof document !== 'undefined' ? document.hidden : false;
  private disposed = false;
  private unlocked = false;

  private unlockedAtMs: number | null = null;
  private firstBgmStartedAtMs: number | null = null;

  private tracks: Record<TrackKey, TrackEntry> = {
    street: {
      key: 'street',
      url: TRACK_URLS.street,
      buffer: null,
      isProcedural: false,
      mp3Loaded: false,
      source: null,
      gain: null,
      stopTimer: null,
    },
    cosmic: {
      key: 'cosmic',
      url: TRACK_URLS.cosmic,
      buffer: null,
      isProcedural: false,
      mp3Loaded: false,
      source: null,
      gain: null,
      stopTimer: null,
    },
  };

  private activeTrackKey: TrackKey | null = null;
  private trackLoadPromises: Partial<Record<TrackKey, Promise<void>>> = {};
  private fallbackTimer: number | null = null;
  private prefetchTimer: number | null = null;

  // Polyphony & rate-limiting state (AudioContext seconds)
  private lastUiClickTime = -1;
  private lastRestockTime = -1;
  private activeRestockVoices = 0;
  private lastVendTime = -1;
  private activeVendVoices = 0;
  private lastCoinTime = -1;
  private activeCoinVoices = 0;
  private lastDoorTime = -1;

  private readonly onVisibilityChange = (): void => {
    if (this.disposed) return;
    this.tabHidden = typeof document !== 'undefined' ? document.hidden : false;
    this.syncPlaybackState();
  };

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  public async unlock(): Promise<void> {
    if (this.disposed) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx) return;

      if (ctx.state === 'suspended' && !this.tabHidden) {
        await ctx.resume();
      }
      this.unlocked = ctx.state === 'running';
      if (this.unlocked && this.unlockedAtMs === null) {
        this.unlockedAtMs = this.nowMs();
      }
      this.applyGains();

      if (!this.unlocked) return;

      const primaryKey = this.getDesiredTrackKey();
      const secondaryKey: TrackKey = primaryKey === 'street' ? 'cosmic' : 'street';

      // If primary buffer is already ready, start immediately; otherwise load primary first
      // with an 800ms procedural fallback timer so BGM is guaranteed within <= 1.0s.
      if (this.tracks[primaryKey].buffer) {
        this.syncBgmTrack(false);
        this.scheduleSecondaryPrefetch(secondaryKey);
      } else {
        this.armProceduralFallbackTimer();
        void this.loadSingleTrack(primaryKey).finally(() => {
          if (!this.disposed) {
            this.scheduleSecondaryPrefetch(secondaryKey);
          }
        });
      }
    } catch {
      // Never throw uncaught errors if autoplay or audio context is blocked
    }
  }

  public applySettings(settings: GameSettings): void {
    this.settings = { ...settings };
    if (this.disposed) return;
    this.applyGains();
    this.syncPlaybackState();
  }

  public setEra(era: EraId): void {
    if (this.era === era) return;
    this.era = era;
    if (this.disposed) return;
    const desired = this.getDesiredTrackKey();
    if (this.unlocked && !this.tracks[desired].buffer) {
      this.armProceduralFallbackTimer();
      void this.loadSingleTrack(desired);
    } else {
      this.syncBgmTrack(true);
    }
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (this.disposed) return;
    this.syncPlaybackState();
  }

  public duckBgm(db = -6, holdSec = 0.18, releaseSec = 0.35): void {
    if (this.disposed || !this.ctx || !this.bgmDuckGain || !this.unlocked) return;
    const now = this.ctx.currentTime;
    const duckRatio = Math.max(0.05, Math.min(1, Math.pow(10, db / 20)));
    const safeHold = Math.max(0.02, holdSec);
    const safeRelease = Math.max(0.05, releaseSec);
    const g = this.bgmDuckGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(0.05, g.value), now);
    g.linearRampToValueAtTime(duckRatio, now + 0.03);
    g.setValueAtTime(duckRatio, now + 0.03 + safeHold);
    g.linearRampToValueAtTime(1.0, now + 0.03 + safeHold + safeRelease);
  }

  public playUiClick(): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (now - this.lastUiClickTime < 0.025) return;
    this.lastUiClickTime = now;

    const jitter = 0.95 + this.rng() * 0.1;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(520 * jitter, now + 0.032);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

    osc.connect(gain).connect(this.sfxGain!);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playDoor(open: boolean): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (now - this.lastDoorTime < 0.08) return;
    this.lastDoorTime = now;

    if (open) {
      // Latch release click + smooth hinge sweep up
      this.triggerFilteredNoise(now, 0.04, 1800, 'bandpass', 2.4, 0.16);
      this.triggerTone(now, 'triangle', 170, 320, 0.14, 0.18, 0.008);
      this.triggerTone(now + 0.018, 'sine', 950, 620, 0.045, 0.12, 0.002);
    } else {
      // Solid steel door thud + double latch click
      this.triggerTone(now, 'sine', 125, 58, 0.13, 0.28, 0.004);
      this.triggerFilteredNoise(now, 0.055, 480, 'lowpass', 1.2, 0.22);
      this.triggerTone(now + 0.045, 'square', 820, 440, 0.03, 0.07, 0.002);
      this.triggerTone(now + 0.075, 'triangle', 1240, 740, 0.035, 0.11, 0.002);
    }
  }

  public playRestockTick(comboIndex = 0): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (now - this.lastRestockTime < 0.032) return;
    if (this.activeRestockVoices >= 5) return;

    this.lastRestockTime = now;
    this.activeRestockVoices++;
    const scale = 1 / Math.sqrt(1 + (this.activeRestockVoices - 1) * 0.65);

    const clamped = Math.max(0, Math.min(18, Math.floor(comboIndex)));
    // Pentatonic ascending pitches for gratifying rail-loading feel
    const pentatonicSemis = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36, 38, 40, 43];
    const semi = pentatonicSemis[clamped] ?? clamped;
    const freq = 392 * Math.pow(2, semi / 12);

    // Metallic rail clack
    this.triggerTone(now, 'triangle', freq * 1.5, freq, 0.065, 0.18 * scale, 0.003);
    this.triggerTone(now, 'sine', freq, freq * 1.02, 0.09, 0.15 * scale, 0.003);
    // Airy slide whoosh
    this.triggerFilteredNoise(now, 0.05, 1400 + clamped * 140, 'bandpass', 2.0, 0.1 * scale);

    window.setTimeout(() => {
      this.activeRestockVoices = Math.max(0, this.activeRestockVoices - 1);
    }, 95);
  }

  public playVendDrop(isIc = false, era?: EraId): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const effectiveEra = era ?? this.era;

    // Strict polyphony & cooldown throttle so high-speed late-game sales never clip
    const minInterval = isIc ? 0.055 : 0.05;
    if (now - this.lastVendTime < minInterval) return;
    if (this.activeVendVoices >= 4) return;

    this.lastVendTime = now;
    this.activeVendVoices++;
    const voiceScale = 1 / Math.sqrt(1 + (this.activeVendVoices - 1) * 0.8);
    const jitter = 0.96 + this.rng() * 0.08;

    let dropOffset = 0;
    if (isIc) {
      // Crisp Japanese IC card chime ("pi-pi!")
      this.triggerTone(now, 'sine', 2093 * jitter, 2093 * jitter, 0.048, 0.14 * voiceScale, 0.002);
      this.triggerTone(now + 0.048, 'sine', 2637 * jitter, 2637 * jitter, 0.065, 0.15 * voiceScale, 0.002);
      dropOffset = 0.065;
    }

    // Iconic tactile Japanese vending machine "ガコン!" (Ga-kon!)
    const t0 = now + dropOffset;
    const mechGain = (isIc ? 0.72 : 1.0) * voiceScale;
    // "Ga" - heavy chute flap impact
    this.triggerTone(t0, 'triangle', 175 * jitter, 88 * jitter, 0.065, 0.24 * mechGain, 0.002);
    this.triggerFilteredNoise(t0, 0.045, 920 * jitter, 'bandpass', 1.8, 0.18 * mechGain);

    // "Kon!" - can lands in pickup tray + metallic can ring
    const t1 = t0 + 0.055;
    this.triggerTone(t1, 'sine', 240 * jitter, 115 * jitter, 0.085, 0.26 * mechGain, 0.002);
    this.triggerTone(t1, 'sine', 1840 * jitter, 1680 * jitter, 0.095, 0.08 * mechGain, 0.002);
    this.triggerFilteredNoise(t1, 0.04, 1550 * jitter, 'bandpass', 2.6, 0.13 * mechGain);

    // Era 4-5 futuristic crystalline shimmer tail
    if (effectiveEra >= 4) {
      const shimmerStart = t0 + 0.03;
      this.triggerTone(shimmerStart, 'sine', 3136 * jitter, 3520 * jitter, 0.13, 0.06 * voiceScale, 0.008);
      this.triggerTone(shimmerStart + 0.025, 'triangle', 4186 * jitter, 4698 * jitter, 0.12, 0.045 * voiceScale, 0.008);
    }

    window.setTimeout(() => {
      this.activeVendVoices = Math.max(0, this.activeVendVoices - 1);
    }, Math.round((dropOffset + 0.19) * 1000));
  }

  public playCoinCollect(): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (now - this.lastCoinTime < 0.065) return;
    if (this.activeCoinVoices >= 3) return;

    this.lastCoinTime = now;
    this.activeCoinVoices++;
    const scale = 1 / Math.sqrt(1 + (this.activeCoinVoices - 1) * 0.7);

    // Crisp cascading Japanese yen coin clinks
    const notes = [2349.32, 2793.83, 3135.96, 3729.31, 4186.01];
    const count = 4 + Math.floor(this.rng() * 2);
    for (let i = 0; i < count; i++) {
      const t = now + i * 0.034;
      const freq = notes[i % notes.length] * (0.98 + this.rng() * 0.04);
      this.triggerTone(t, 'sine', freq, freq * 1.005, 0.11, 0.14 * scale, 0.002);
      this.triggerTone(t, 'triangle', freq * 2.41, freq * 2.39, 0.055, 0.045 * scale, 0.001);
    }
    this.triggerFilteredNoise(now, 0.04, 3400, 'highpass', 1.4, 0.07 * scale);

    window.setTimeout(() => {
      this.activeCoinVoices = Math.max(0, this.activeCoinVoices - 1);
    }, 240);
  }

  public playUpgrade(): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // Bright mechanical latch
    this.triggerFilteredNoise(now, 0.035, 1900, 'bandpass', 2.5, 0.15);
    this.triggerTone(now, 'triangle', 320, 640, 0.055, 0.15, 0.002);

    // Cheerful major-9th harmonic chord
    const chord = [523.25, 659.25, 783.99, 987.77, 1174.66];
    chord.forEach((freq, i) => {
      const t = now + 0.035 + i * 0.026;
      this.triggerTone(t, 'triangle', freq, freq, 0.28, 0.11, 0.006);
      this.triggerTone(t, 'sine', freq * 2, freq * 2, 0.18, 0.04, 0.005);
    });
  }

  public playEraAdvance(): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // Soft rising swell
    this.triggerFilteredNoise(now, 0.35, 1600, 'bandpass', 1.5, 0.12);
    this.triggerTone(now, 'sine', 130.81, 261.63, 0.45, 0.2, 0.04);

    // Rich uplifting fanfare progression
    const fanfare: Array<{ freq: number; delay: number; dur: number; amp: number }> = [
      { freq: 349.23, delay: 0.05, dur: 0.22, amp: 0.12 }, // F4
      { freq: 392.0, delay: 0.14, dur: 0.22, amp: 0.12 },  // G4
      { freq: 523.25, delay: 0.24, dur: 0.55, amp: 0.15 }, // C5
      { freq: 659.25, delay: 0.28, dur: 0.52, amp: 0.13 }, // E5
      { freq: 783.99, delay: 0.32, dur: 0.52, amp: 0.13 }, // G5
      { freq: 1046.5, delay: 0.4, dur: 0.7, amp: 0.15 },   // C6
      { freq: 1318.5, delay: 0.46, dur: 0.65, amp: 0.09 }, // E6
    ];
    for (const n of fanfare) {
      const t = now + n.delay;
      this.triggerTone(t, 'triangle', n.freq, n.freq, n.dur, n.amp, 0.012);
      this.triggerTone(t, 'sine', n.freq * 0.5, n.freq * 0.5, n.dur * 0.9, n.amp * 0.55, 0.015);
    }
  }

  public playFeverStart(): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // Crisp pressurized soda fizz sweep
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensureNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(2200, now);
    filter.frequency.exponentialRampToValueAtTime(7600, now + 0.34);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.24, now + 0.03);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    noise.connect(filter).connect(nGain).connect(this.sfxGain!);
    noise.start(now);
    noise.stop(now + 0.44);

    // Chilled sparkle chord (D major 9)
    const sparkle = [587.33, 739.99, 880.0, 1108.73, 1318.51, 1760.0];
    sparkle.forEach((freq, idx) => {
      const t = now + 0.05 + idx * 0.035;
      this.triggerTone(t, 'sine', freq, freq * 1.004, 0.35, 0.11, 0.004);
      this.triggerTone(t, 'triangle', freq * 2, freq * 2, 0.2, 0.035, 0.004);
    });
  }

  public playGoldenCan(): void {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // Sparkling rare chime arpeggio
    const arp = [783.99, 987.77, 1174.66, 1479.98, 1760.0, 2349.32];
    arp.forEach((freq, i) => {
      const t = now + i * 0.045;
      this.triggerTone(t, 'sine', freq, freq, 0.42, 0.13, 0.004);
      this.triggerTone(t, 'sine', freq * 1.006, freq * 1.006, 0.36, 0.06, 0.006);
      this.triggerTone(t, 'triangle', freq * 2, freq * 2, 0.18, 0.035, 0.003);
    });
  }

  public getDiagnostics(): AudioDiagnostics {
    const bgmLoaded: string[] = [];
    for (const key of ['street', 'cosmic'] as TrackKey[]) {
      const entry = this.tracks[key];
      if (entry.buffer) {
        bgmLoaded.push(entry.isProcedural ? `${key}:procedural` : key);
      }
    }

    let activeTrack: string | null = null;
    if (
      this.unlocked &&
      this.settings.bgmEnabled &&
      !this.paused &&
      !this.tabHidden &&
      this.activeTrackKey &&
      this.tracks[this.activeTrackKey].source
    ) {
      const entry = this.tracks[this.activeTrackKey];
      activeTrack = entry.isProcedural ? `${entry.key}:procedural` : entry.key;
    }

    const firstTapToBgmMs =
      this.unlockedAtMs !== null && this.firstBgmStartedAtMs !== null
        ? Math.max(0, Math.round(this.firstBgmStartedAtMs - this.unlockedAtMs))
        : null;

    return {
      unlocked: this.unlocked,
      bgmLoaded,
      activeTrack,
      unlockedAtMs: this.unlockedAtMs !== null ? Math.round(this.unlockedAtMs) : null,
      firstBgmStartedAtMs: this.firstBgmStartedAtMs !== null ? Math.round(this.firstBgmStartedAtMs) : null,
      firstTapToBgmMs,
    };
  }

  public getStatus(): AudioDiagnostics {
    return this.getDiagnostics();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.clearFallbackTimer();
    if (this.prefetchTimer !== null) {
      window.clearTimeout(this.prefetchTimer);
      this.prefetchTimer = null;
    }

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }

    for (const key of ['street', 'cosmic'] as TrackKey[]) {
      this.stopTrackImmediate(this.tracks[key]);
      this.tracks[key].buffer = null;
      this.tracks[key].mp3Loaded = false;
    }
    this.activeTrackKey = null;

    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.compressor = null;
    this.masterGain = null;
    this.bgmGain = null;
    this.bgmDuckGain = null;
    this.sfxGain = null;
    this.noiseBuffer = null;
    this.unlocked = false;
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  private getDesiredTrackKey(): TrackKey {
    return this.era >= 4 ? 'cosmic' : 'street';
  }

  private clearFallbackTimer(): void {
    if (this.fallbackTimer !== null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
  }

  private armProceduralFallbackTimer(): void {
    if (this.fallbackTimer !== null || typeof window === 'undefined') return;
    this.fallbackTimer = window.setTimeout(() => {
      this.fallbackTimer = null;
      if (this.disposed || !this.ctx || !this.unlocked) return;
      if (!this.settings.bgmEnabled || this.paused || this.tabHidden) return;
      const desired = this.getDesiredTrackKey();
      const entry = this.tracks[desired];
      if (!entry.buffer) {
        entry.buffer = this.buildProceduralBgmBuffer(this.ctx, desired);
        entry.isProcedural = true;
        this.syncBgmTrack(false);
      }
    }, 800);
  }

  private scheduleSecondaryPrefetch(secondaryKey: TrackKey): void {
    if (this.disposed || typeof window === 'undefined') return;
    if (this.tracks[secondaryKey].mp3Loaded || this.trackLoadPromises[secondaryKey]) return;
    if (this.prefetchTimer !== null) return;
    this.prefetchTimer = window.setTimeout(() => {
      this.prefetchTimer = null;
      if (this.disposed || !this.ctx) return;
      void this.loadSingleTrack(secondaryKey);
    }, 1200);
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, ctx.currentTime);
    compressor.knee.setValueAtTime(12, ctx.currentTime);
    compressor.ratio.setValueAtTime(6, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.18, ctx.currentTime);

    const masterGain = ctx.createGain();
    const bgmGain = ctx.createGain();
    const bgmDuckGain = ctx.createGain();
    bgmDuckGain.gain.setValueAtTime(1.0, ctx.currentTime);
    const sfxGain = ctx.createGain();

    bgmGain.connect(bgmDuckGain);
    bgmDuckGain.connect(masterGain);
    sfxGain.connect(masterGain);
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    this.ctx = ctx;
    this.compressor = compressor;
    this.masterGain = masterGain;
    this.bgmGain = bgmGain;
    this.bgmDuckGain = bgmDuckGain;
    this.sfxGain = sfxGain;
    this.applyGains();

    return ctx;
  }

  private applyGains(): void {
    if (!this.ctx || !this.masterGain || !this.bgmGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const bgmVol =
      this.settings.bgmEnabled && !this.paused && !this.tabHidden
        ? Math.max(0, Math.min(1, this.settings.bgmVolume))
        : 0;
    const sfxVol = this.settings.sfxEnabled ? Math.max(0, Math.min(1, this.settings.sfxVolume)) : 0;

    this.masterGain.gain.setTargetAtTime(1.0, now, 0.02);
    this.bgmGain.gain.setTargetAtTime(bgmVol, now, 0.06);
    this.sfxGain.gain.setTargetAtTime(sfxVol, now, 0.02);
  }

  private canPlaySfx(): boolean {
    if (this.disposed || !this.settings.sfxEnabled) return false;
    if (!this.ctx || !this.sfxGain || !this.unlocked) return false;
    if (this.ctx.state !== 'running') return false;
    if (this.tabHidden) return false;
    return true;
  }

  private syncPlaybackState(): void {
    if (!this.ctx) return;
    this.applyGains();

    const shouldSuspend = this.tabHidden || this.paused;
    if (shouldSuspend) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (this.unlocked) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.syncBgmTrack(true);
    }
  }

  private loadSingleTrack(key: TrackKey): Promise<void> {
    if (this.disposed || !this.ctx) return Promise.resolve();
    const entry = this.tracks[key];
    if (entry.mp3Loaded) return Promise.resolve();
    const existing = this.trackLoadPromises[key];
    if (existing) return existing;

    const promise = (async () => {
      try {
        const res = await fetch(entry.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arr = await res.arrayBuffer();
        if (this.disposed || !this.ctx) return;
        const decoded = await this.ctx.decodeAudioData(arr);
        if (this.disposed) return;

        const isDesired = this.getDesiredTrackKey() === key;
        if (isDesired) {
          this.clearFallbackTimer();
        }
        const wasPlayingProcedural =
          this.activeTrackKey === key && entry.isProcedural && Boolean(entry.source);

        entry.buffer = decoded;
        entry.isProcedural = false;
        entry.mp3Loaded = true;

        if (wasPlayingProcedural) {
          this.crossfadeWithinEntry(entry, 1.4);
        } else if (
          this.unlocked &&
          this.settings.bgmEnabled &&
          !this.paused &&
          !this.tabHidden &&
          isDesired
        ) {
          this.syncBgmTrack(false);
        }
      } catch {
        if (this.disposed || !this.ctx) return;
        if (!entry.buffer) {
          entry.buffer = this.buildProceduralBgmBuffer(this.ctx, key);
          entry.isProcedural = true;
          if (
            this.unlocked &&
            this.settings.bgmEnabled &&
            !this.paused &&
            !this.tabHidden &&
            this.getDesiredTrackKey() === key
          ) {
            this.syncBgmTrack(false);
          }
        }
      } finally {
        delete this.trackLoadPromises[key];
      }
    })();

    this.trackLoadPromises[key] = promise;
    return promise;
  }

  private syncBgmTrack(crossfade: boolean): void {
    if (this.disposed || !this.ctx || !this.bgmGain || !this.unlocked) return;
    const desired = this.getDesiredTrackKey();
    const desiredEntry = this.tracks[desired];

    if (!this.settings.bgmEnabled) {
      this.stopAllBgmTracks(crossfade);
      this.activeTrackKey = null;
      return;
    }

    if (!desiredEntry.buffer) return;
    if (this.activeTrackKey === desired && desiredEntry.source) return;

    const prevKey = this.activeTrackKey;
    const prevEntry = prevKey && prevKey !== desired ? this.tracks[prevKey] : null;
    this.activeTrackKey = desired;

    const fadeSec = crossfade && prevEntry?.source ? 1.4 : 0.35;
    this.startTrack(desiredEntry, fadeSec);
    if (prevEntry && prevEntry.source) {
      this.fadeOutAndStopTrack(prevEntry, fadeSec);
    }
  }

  private crossfadeWithinEntry(entry: TrackEntry, fadeSec: number): void {
    if (!this.ctx || !this.bgmGain || !entry.buffer) return;
    const oldSource = entry.source;
    const oldGain = entry.gain;
    // Detach old nodes so startTrack fades in the new decoded MP3 while old procedural fades out
    entry.source = null;
    entry.gain = null;

    this.startTrack(entry, fadeSec);

    if (oldSource && oldGain) {
      const now = this.ctx.currentTime;
      try {
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setValueAtTime(oldGain.gain.value, now);
        oldGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      } catch {
        // ignore scheduling errors on closed contexts
      }
      window.setTimeout(() => {
        try {
          oldSource.stop();
        } catch {
          // ignore
        }
        try {
          oldSource.disconnect();
          oldGain.disconnect();
        } catch {
          // ignore
        }
      }, Math.ceil((fadeSec + 0.1) * 1000));
    }
  }

  private startTrack(entry: TrackEntry, fadeSec: number): void {
    if (!this.ctx || !this.bgmGain || !entry.buffer) return;
    if (entry.stopTimer !== null) {
      window.clearTimeout(entry.stopTimer);
      entry.stopTimer = null;
    }
    this.stopTrackImmediate(entry);

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = entry.buffer;
    src.loop = true;

    const trackGain = this.ctx.createGain();
    trackGain.gain.setValueAtTime(0.0001, now);
    trackGain.gain.linearRampToValueAtTime(1.0, now + fadeSec);

    src.connect(trackGain).connect(this.bgmGain);
    src.start(now);

    if (this.firstBgmStartedAtMs === null) {
      this.firstBgmStartedAtMs = this.nowMs();
    }

    entry.source = src;
    entry.gain = trackGain;
  }

  private fadeOutAndStopTrack(entry: TrackEntry, fadeSec: number): void {
    if (!this.ctx || !entry.source || !entry.gain) return;
    const now = this.ctx.currentTime;
    try {
      entry.gain.gain.cancelScheduledValues(now);
      entry.gain.gain.setValueAtTime(entry.gain.gain.value, now);
      entry.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    } catch {
      // ignore scheduling errors on closed contexts
    }

    const srcRef = entry.source;
    const gainRef = entry.gain;
    entry.source = null;
    entry.gain = null;

    if (entry.stopTimer !== null) {
      window.clearTimeout(entry.stopTimer);
    }
    entry.stopTimer = window.setTimeout(() => {
      entry.stopTimer = null;
      try {
        srcRef.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        srcRef.disconnect();
        gainRef.disconnect();
      } catch {
        // ignore
      }
    }, Math.ceil((fadeSec + 0.1) * 1000));
  }

  private stopAllBgmTracks(crossfade: boolean): void {
    for (const key of ['street', 'cosmic'] as TrackKey[]) {
      const entry = this.tracks[key];
      if (!entry.source) continue;
      if (crossfade) {
        this.fadeOutAndStopTrack(entry, 0.4);
      } else {
        this.stopTrackImmediate(entry);
      }
    }
  }

  private stopTrackImmediate(entry: TrackEntry): void {
    if (entry.stopTimer !== null) {
      window.clearTimeout(entry.stopTimer);
      entry.stopTimer = null;
    }
    if (entry.source) {
      try {
        entry.source.stop();
      } catch {
        // ignore
      }
      try {
        entry.source.disconnect();
      } catch {
        // ignore
      }
      entry.source = null;
    }
    if (entry.gain) {
      try {
        entry.gain.disconnect();
      } catch {
        // ignore
      }
      entry.gain = null;
    }
  }

  private buildProceduralBgmBuffer(ctx: AudioContext, key: TrackKey): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const bpm = key === 'street' ? 102 : 110;
    const beatSec = 60 / bpm;
    const bars = 4;
    const beatsTotal = bars * 4;
    const duration = beatsTotal * beatSec;
    const length = Math.floor(duration * sampleRate);

    const buffer = ctx.createBuffer(2, length, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    // Warm city-pop / futuristic lounge chord progressions (MIDI notes)
    const chords =
      key === 'street'
        ? [
            [53, 60, 64, 67, 69], // Fmaj9
            [52, 59, 62, 67, 71], // Em7
            [50, 57, 60, 64, 67], // Dm9
            [48, 55, 59, 62, 67], // Cmaj9
          ]
        : [
            [51, 58, 63, 67, 70], // Ebmaj7
            [53, 60, 65, 68, 72], // Fm9
            [46, 53, 58, 62, 67], // Bbmaj9/add13
            [48, 55, 60, 63, 67], // Cm7
          ];

    const midiToFreq = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

    // Render Rhodes-like electric piano chords + gentle marimba/arp plucks
    for (let bar = 0; bar < bars; bar++) {
      const chord = chords[bar];
      const barStart = bar * 4 * beatSec;

      // Soft sustained pad + Rhodes voicing
      chord.forEach((midi, voiceIdx) => {
        const freq = midiToFreq(midi);
        const startSample = Math.floor(barStart * sampleRate);
        const noteLenSamples = Math.floor(4 * beatSec * sampleRate);
        const pan = ((voiceIdx / (chord.length - 1)) - 0.5) * 0.45;
        const gainL = Math.cos(((pan + 1) * Math.PI) / 4);
        const gainR = Math.sin(((pan + 1) * Math.PI) / 4);

        for (let i = 0; i < noteLenSamples; i++) {
          const idx = (startSample + i) % length;
          const t = i / sampleRate;
          const env =
            Math.min(1, t / 0.04) *
            (0.45 + 0.55 * Math.exp(-t * (key === 'street' ? 1.15 : 0.85))) *
            Math.min(1, (4 * beatSec - t) / 0.06);
          const bell = Math.exp(-t * 8.0) * 0.35;
          const val =
            (Math.sin(2 * Math.PI * freq * t) +
              0.22 * Math.sin(2 * Math.PI * freq * 2 * t) +
              bell * Math.sin(2 * Math.PI * freq * 3 * t)) *
            env *
            0.055;
          left[idx] += val * gainL;
          right[idx] += val * gainR;
        }
      });

      // Gentle rhythmic marimba / shimmer eighth notes
      const steps = 8;
      for (let step = 0; step < steps; step++) {
        if (key === 'street' && step % 3 === 2) continue;
        const noteMidi = chord[(step + bar) % chord.length] + 12;
        const freq = midiToFreq(noteMidi);
        const startSample = Math.floor((barStart + step * 0.5 * beatSec) * sampleRate);
        const pluckSamples = Math.floor(0.45 * beatSec * sampleRate);
        const pan = step % 2 === 0 ? -0.3 : 0.3;
        const gL = Math.cos(((pan + 1) * Math.PI) / 4);
        const gR = Math.sin(((pan + 1) * Math.PI) / 4);

        for (let i = 0; i < pluckSamples; i++) {
          const idx = (startSample + i) % length;
          const t = i / sampleRate;
          const env = Math.min(1, t / 0.008) * Math.exp(-t * (key === 'street' ? 10 : 7));
          const val =
            (Math.sin(2 * Math.PI * freq * t) + 0.18 * Math.sin(2 * Math.PI * freq * 4 * t)) *
            env *
            0.045;
          left[idx] += val * gL;
          right[idx] += val * gR;
        }
      }
    }

    return buffer;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = this.rng() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private triggerTone(
    startTime: number,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    peakGain: number,
    attack = 0.005,
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    if (Math.abs(endFreq - startFreq) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }

    const safeAttack = Math.min(attack, duration * 0.4);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + safeAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain).connect(this.sfxGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.015);
  }

  private triggerFilteredNoise(
    startTime: number,
    duration: number,
    freq: number,
    filterType: BiquadFilterType,
    q: number,
    peakGain: number,
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.ensureNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + Math.min(0.004, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter).connect(gain).connect(this.sfxGain);
    src.start(startTime);
    src.stop(startTime + duration + 0.015);
  }
}
