export type Easing = (t: number) => number;

export const easeInQuad: Easing = (t) => t * t;

export const easeOutCubic: Easing = (t) => 1 - Math.pow(1 - t, 3);

export const easeInOutCubic: Easing = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const easeOutBack: Easing = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

interface ActiveTween {
  elapsed: number;
  duration: number;
  easing: Easing;
  onUpdate: (value: number) => void;
  onComplete?: () => void;
  tag?: string;
}

export class TweenManager {
  private readonly tweens: ActiveTween[] = [];

  tween(
    durationSec: number,
    onUpdate: (value: number) => void,
    easing: Easing = easeOutCubic,
    onComplete?: () => void,
    tag?: string,
  ): void {
    if (tag) {
      this.cancelTag(tag);
    }
    if (durationSec <= 0) {
      onUpdate(easing(1));
      onComplete?.();
      return;
    }
    this.tweens.push({
      elapsed: 0,
      duration: durationSec,
      easing,
      onUpdate,
      onComplete,
      tag,
    });
  }

  cancelTag(tag: string): void {
    for (let i = this.tweens.length - 1; i >= 0; i -= 1) {
      if (this.tweens[i].tag === tag) {
        this.tweens.splice(i, 1);
      }
    }
  }

  clear(): void {
    this.tweens.length = 0;
  }

  update(delta: number): void {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    for (let i = this.tweens.length - 1; i >= 0; i -= 1) {
      const t = this.tweens[i];
      t.elapsed += dt;
      const k = Math.min(t.elapsed / t.duration, 1);
      t.onUpdate(t.easing(k));
      if (t.elapsed >= t.duration) {
        this.tweens.splice(i, 1);
        t.onComplete?.();
      }
    }
  }
}
