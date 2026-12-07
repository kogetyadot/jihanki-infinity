const UNITS = [
  { threshold: 1e24, suffix: '𥝱' },
  { threshold: 1e20, suffix: '垓' },
  { threshold: 1e16, suffix: '京' },
  { threshold: 1e12, suffix: '兆' },
  { threshold: 1e8, suffix: '億' },
  { threshold: 1e4, suffix: '万' },
] as const;

export function formatNumber(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '∞';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs < 10000) {
    return `${sign}${Math.floor(abs).toLocaleString('ja-JP')}`;
  }
  for (const unit of UNITS) {
    if (abs >= unit.threshold) {
      const scaled = abs / unit.threshold;
      const fixed = scaled >= 100 ? scaled.toFixed(1) : scaled.toFixed(decimals);
      return `${sign}${fixed}${unit.suffix}`;
    }
  }
  return `${sign}${abs.toExponential(2)}`;
}

export function formatMultiplier(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '∞';
  if (Math.abs(value) < 10000) {
    return value.toFixed(decimals);
  }
  return formatNumber(value, decimals);
}

export function formatYen(value: number, decimals = 2): string {
  return `¥${formatNumber(value, decimals)}`;
}

export function formatRateYen(value: number): string {
  if (!Number.isFinite(value)) return '¥∞/秒';
  if (value < 100) {
    return `¥${value.toFixed(value < 10 ? 1 : 0)}/秒`;
  }
  return `¥${formatNumber(value, 2)}/秒`;
}

export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '∞';
  if (value < 10000) return `${Math.floor(value).toLocaleString('ja-JP')}本`;
  return `${formatNumber(value, 2)}本`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}時間${m}分`;
  if (m > 0) return `${m}分${rem}秒`;
  return `${rem}秒`;
}
