import type { DrinkVessel } from '../types/game';

export const TITLE_LOGO_SVG = `
<svg class="jh-title-logo-svg" viewBox="0 0 560 196" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="自販機インフィニティ JIHANKI INFINITY">
  <defs>
    <linearGradient id="jhLogoCrimson" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ff5a4e" />
      <stop offset="52%" stop-color="#dc2626" />
      <stop offset="100%" stop-color="#991b1b" />
    </linearGradient>
    <linearGradient id="jhLogoEnamel" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="70%" stop-color="#f8f4ec" />
      <stop offset="100%" stop-color="#e2d9c8" />
    </linearGradient>
    <linearGradient id="jhLogoGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fef08a" />
      <stop offset="48%" stop-color="#f59e0b" />
      <stop offset="100%" stop-color="#ea580c" />
    </linearGradient>
    <linearGradient id="jhLogoGlass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1e293b" />
      <stop offset="100%" stop-color="#0b1322" />
    </linearGradient>
    <linearGradient id="jhLogoOrbit" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.2" />
      <stop offset="45%" stop-color="#fbbf24" />
      <stop offset="100%" stop-color="#c084fc" />
    </linearGradient>
    <filter id="jhLogoShadow" x="-10%" y="-10%" width="125%" height="130%">
      <feDropShadow dx="0" dy="5" stdDeviation="3" flood-color="#090d16" flood-opacity="0.65" />
    </filter>
  </defs>

  <!-- Subtle cosmic orbital ring tying corner origin to galaxy -->
  <ellipse cx="284" cy="100" rx="242" ry="52" transform="rotate(-7 284 100)" stroke="url(#jhLogoOrbit)" stroke-width="3.5" stroke-dasharray="10 7" opacity="0.72" />

  <!-- Vending machine crest on the left -->
  <g transform="translate(22 22) rotate(-5 46 66)" filter="url(#jhLogoShadow)">
    <rect x="4" y="6" width="84" height="128" rx="12" fill="url(#jhLogoCrimson)" stroke="#0f172a" stroke-width="5" />
    <rect x="10" y="10" width="72" height="6" rx="3" fill="#fca5a5" opacity="0.55" />
    <!-- Display glass window -->
    <rect x="13" y="21" width="66" height="54" rx="6" fill="url(#jhLogoGlass)" stroke="#0f172a" stroke-width="3" />
    <!-- Mini beverage rows inside -->
    <rect x="19" y="28" width="12" height="18" rx="3" fill="#38bdf8" />
    <rect x="35" y="28" width="12" height="18" rx="3" fill="#fbbf24" />
    <rect x="51" y="28" width="12" height="18" rx="3" fill="#34d399" />
    <rect x="19" y="51" width="12" height="18" rx="3" fill="#f87171" />
    <rect x="35" y="51" width="12" height="18" rx="3" fill="#f8fafc" />
    <rect x="51" y="51" width="12" height="18" rx="3" fill="#a855f7" />
    <!-- Temperature LED bar -->
    <rect x="17" y="47" width="26" height="3" rx="1.5" fill="#0ea5e9" />
    <rect x="47" y="47" width="24" height="3" rx="1.5" fill="#f97316" />
    <!-- Coin slot & digital price readout -->
    <rect x="53" y="81" width="24" height="11" rx="2.5" fill="#0f172a" />
    <rect x="56" y="85" width="14" height="3.5" rx="1" fill="#34d399" />
    <circle cx="74" cy="86.5" r="2.2" fill="#fbbf24" />
    <!-- Pickup chute flap -->
    <rect x="14" y="99" width="64" height="22" rx="4" fill="#1e293b" stroke="#0f172a" stroke-width="2.5" />
    <rect x="20" y="104" width="52" height="4" rx="2" fill="#475569" />
    <!-- Feet -->
    <rect x="12" y="134" width="14" height="7" rx="2" fill="#0f172a" />
    <rect x="66" y="134" width="14" height="7" rx="2" fill="#0f172a" />
  </g>

  <!-- Fizzing starburst emblem top-right -->
  <g transform="translate(490 26) rotate(14)" filter="url(#jhLogoShadow)">
    <rect x="0" y="8" width="26" height="42" rx="6" fill="#0ea5e9" stroke="#0f172a" stroke-width="3.5" />
    <rect x="3" y="4" width="20" height="5" rx="2" fill="#e2e8f0" stroke="#0f172a" stroke-width="2" />
    <path d="M5 24 L21 18 L21 26 L5 32 Z" fill="#fef08a" opacity="0.95" />
    <circle cx="8" cy="-4" r="3.5" fill="#7dd3fc" stroke="#0f172a" stroke-width="1.5" />
    <circle cx="20" cy="-9" r="5" fill="#fef08a" stroke="#0f172a" stroke-width="1.5" />
  </g>

  <!-- Main Japanese Title: 自販機 -->
  <g filter="url(#jhLogoShadow)">
    <text
      x="128"
      y="82"
      font-family="'M PLUS Rounded 1c', 'Zen Maru Gothic', 'Hiragino Maru Gothic ProN', sans-serif"
      font-weight="900"
      font-size="60"
      letter-spacing="4"
      fill="url(#jhLogoEnamel)"
      stroke="#0f172a"
      stroke-width="11"
      stroke-linejoin="round"
      paint-order="stroke fill"
    >自販機</text>

    <!-- Second row tilted slightly for kinetic game-logo feel -->
    <g transform="rotate(-1.8 316 125)">
      <text
        x="130"
        y="134"
        font-family="'M PLUS Rounded 1c', 'Zen Maru Gothic', 'Hiragino Maru Gothic ProN', sans-serif"
        font-weight="900"
        font-size="47"
        letter-spacing="1.5"
        fill="url(#jhLogoGold)"
        stroke="#0f172a"
        stroke-width="10"
        stroke-linejoin="round"
        paint-order="stroke fill"
      >インフィニティ</text>
    </g>
  </g>

  <!-- Enamel Sub-Plate -->
  <g transform="translate(142 150)" filter="url(#jhLogoShadow)">
    <rect x="0" y="0" width="286" height="30" rx="15" fill="#0f172a" stroke="#e2d9c8" stroke-width="2.5" />
    <circle cx="18" cy="15" r="5" fill="#38bdf8" />
    <circle cx="268" cy="15" r="5" fill="#ef4444" />
    <text
      x="143"
      y="20"
      text-anchor="middle"
      font-family="'M PLUS Rounded 1c', sans-serif"
      font-weight="800"
      font-size="13.5"
      letter-spacing="3.5"
      fill="#f8fafc"
    >JIHANKI INFINITY</text>
  </g>

  <!-- Sparkle stars -->
  <path d="M114 26 L117 34 L125 37 L117 40 L114 48 L111 40 L103 37 L111 34 Z" fill="#fef08a" stroke="#0f172a" stroke-width="1.5" />
  <path d="M466 124 L468.5 130.5 L475 133 L468.5 135.5 L466 142 L463.5 135.5 L457 133 L463.5 130.5 Z" fill="#7dd3fc" stroke="#0f172a" stroke-width="1.5" />
</svg>
`.trim();

export const MILESTONE_FALLBACK_SVG = `
<svg class="jh-milestone-svg" viewBox="0 0 360 190" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="宇宙販売帝国達成">
  <defs>
    <radialGradient id="jhMileGlow" cx="50%" cy="50%" r="55%">
      <stop offset="0%" stop-color="#a855f7" stop-opacity="0.7" />
      <stop offset="55%" stop-color="#2563eb" stop-opacity="0.32" />
      <stop offset="100%" stop-color="#090d16" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="jhMileGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fef08a" />
      <stop offset="100%" stop-color="#f59e0b" />
    </linearGradient>
  </defs>
  <rect width="360" height="190" rx="12" fill="#090d1a" />
  <rect width="360" height="190" rx="12" fill="url(#jhMileGlow)" />
  <ellipse cx="180" cy="100" rx="128" ry="34" transform="rotate(-12 180 100)" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="8 6" opacity="0.75" />
  <ellipse cx="180" cy="100" rx="106" ry="26" transform="rotate(14 180 100)" stroke="#f59e0b" stroke-width="2" opacity="0.8" />
  <g transform="translate(148 40)">
    <rect x="0" y="0" width="64" height="106" rx="10" fill="#1e1b4b" stroke="#facc15" stroke-width="3" />
    <rect x="9" y="12" width="46" height="44" rx="4" fill="#0f172a" stroke="#38bdf8" stroke-width="2" />
    <rect x="14" y="18" width="10" height="14" rx="2" fill="#38bdf8" />
    <rect x="27" y="18" width="10" height="14" rx="2" fill="#facc15" />
    <rect x="40" y="18" width="10" height="14" rx="2" fill="#c084fc" />
    <rect x="14" y="36" width="10" height="14" rx="2" fill="#34d399" />
    <rect x="27" y="36" width="10" height="14" rx="2" fill="#f472b6" />
    <rect x="40" y="36" width="10" height="14" rx="2" fill="#f8fafc" />
    <rect x="12" y="72" width="40" height="18" rx="4" fill="#090d16" stroke="#facc15" stroke-width="1.5" />
    <circle cx="32" cy="63" r="4" fill="url(#jhMileGold)" />
  </g>
  <circle cx="54" cy="42" r="2.5" fill="#fef08a" />
  <circle cx="304" cy="44" r="3" fill="#7dd3fc" />
  <circle cx="72" cy="144" r="2" fill="#f0abfc" />
  <circle cx="294" cy="138" r="2.5" fill="#fef08a" />
  <path d="M180 16 L183 25 L192 28 L183 31 L180 40 L177 31 L168 28 L177 25 Z" fill="#fef08a" />
</svg>
`.trim();

const svgWrap = (inner: string, extraClass = '') =>
  `<svg class="jh-icon${extraClass ? ` ${extraClass}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const ICON = {
  yen: svgWrap(
    `<circle cx="12" cy="12" r="9" opacity="0.22" fill="currentColor" stroke="none"/><path d="M7.5 6.5 12 12l4.5-5.5"/><path d="M12 12v6.5"/><path d="M8.5 12.5h7"/><path d="M8.5 15.5h7"/>`,
  ),
  rate: svgWrap(
    `<path d="M3 16.5 8.5 11l3.5 3.5L20.5 6"/><path d="M15.5 6h5v5"/><path d="M3 20h18" opacity="0.45"/>`,
  ),
  can: svgWrap(
    `<rect x="7" y="4" width="10" height="16" rx="2.5"/><path d="M7 8h10"/><path d="M7 16h10"/><path d="M10 2.5h4"/><path d="M10.5 11.5h3"/>`,
  ),
  bottle: svgWrap(
    `<path d="M10 3h4v2.5l2 2.5v11a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V8l2-2.5V3z"/><path d="M9.5 3h5"/><path d="M8 12h8"/><path d="M8 15.5h8"/>`,
  ),
  crate: svgWrap(
    `<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M7 9V6.5a1.5 1.5 0 0 1 3 0V9"/><path d="M14 9V6.5a1.5 1.5 0 0 1 3 0V9"/><path d="M3 13.5h18"/><path d="M8 16.5h2"/><path d="M14 16.5h2"/>`,
  ),
  door: svgWrap(
    `<rect x="4" y="3" width="16" height="18" rx="2" opacity="0.25" fill="currentColor" stroke="none"/><path d="M5 20V4a1 1 0 0 1 1-1h8l5 2v14l-5 2H6a1 1 0 0 1-1-1z"/><path d="M14 3v18"/><circle cx="11.5" cy="12" r="1" fill="currentColor"/>`,
  ),
  coin: svgWrap(
    `<ellipse cx="12" cy="8" rx="6.5" ry="3" fill="currentColor" fill-opacity="0.22"/><path d="M5.5 8v4c0 1.66 2.91 3 6.5 3s6.5-1.34 6.5-3V8"/><path d="M5.5 12v4c0 1.66 2.91 3 6.5 3s6.5-1.34 6.5-3v-4"/><path d="M12 6.5v3" opacity="0.8"/>`,
  ),
  snowflake: svgWrap(
    `<path d="M12 2.5v19"/><path d="M4.2 7l15.6 10"/><path d="M19.8 7L4.2 17"/><path d="m9.5 4.5 2.5 2 2.5-2"/><path d="m9.5 19.5 2.5-2 2.5 2"/><path d="m4.5 10.2 2.5-.8-.2-2.6"/><path d="m19.5 13.8-2.5.8.2 2.6"/>`,
  ),
  flame: svgWrap(
    `<path d="M12.5 2.8c.5 3.6-2.5 5-2.5 8.2 0 1.3.9 2.2 2 2.2 1.4 0 2.3-1.2 2.3-2.9 2.4 1.4 3.7 3.7 3.7 6.1a6 6 0 1 1-12 0c0-4.1 2.7-7.2 6.5-13.6z" fill="currentColor" fill-opacity="0.22"/>`,
  ),
  sparkle: svgWrap(
    `<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" fill="currentColor" fill-opacity="0.25"/><path d="M19 3v3"/><path d="M17.5 4.5h3"/><path d="M5 17.5v3"/><path d="M3.5 19h3"/>`,
  ),
  map: svgWrap(
    `<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5z"/><path d="M9 4v13.5"/><path d="M15 6.5V20"/>`,
  ),
  wrench: svgWrap(
    `<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.7-3.7a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 1 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.7 3.7z"/>`,
  ),
  truck: svgWrap(
    `<rect x="2" y="7" width="12" height="9" rx="1.5"/><path d="M14 10h4.2l2.8 3.2V16h-7v-6z"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17.5" cy="17.5" r="2"/>`,
  ),
  drone: svgWrap(
    `<path d="M4 6h5"/><path d="M15 6h5"/><path d="m6.5 6 2.5 5"/><path d="m17.5 6-2.5 5"/><rect x="8" y="10.5" width="8" height="3.5" rx="1.5"/><rect x="10" y="15.5" width="4" height="5" rx="1" fill="currentColor" fill-opacity="0.25"/><path d="M12 14v1.5"/>`,
  ),
  quantum: svgWrap(
    `<circle cx="12" cy="12" r="2.2" fill="currentColor"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(30 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-30 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(90 12 12)"/>`,
  ),
  crown: svgWrap(
    `<path d="M3.5 18.5h17"/><path d="m4.5 15.5-1.5-8 5 4 4-6 4 6 5-4-1.5 8h-15z" fill="currentColor" fill-opacity="0.22"/>`,
  ),
  speakerOn: svgWrap(
    `<path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" fill-opacity="0.2"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.2 5.8a8.8 8.8 0 0 1 0 12.4"/>`,
  ),
  speakerOff: svgWrap(
    `<path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" fill-opacity="0.15"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/>`,
  ),
  music: svgWrap(
    `<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5" fill="currentColor" fill-opacity="0.25"/><circle cx="16.5" cy="15.5" r="2.5" fill="currentColor" fill-opacity="0.25"/>`,
  ),
  gear: svgWrap(
    `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.82 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`,
  ),
  close: svgWrap(`<path d="m18 6-12 12"/><path d="m6 6 12 12"/>`),
  chevronLeft: svgWrap(`<path d="m15 18-6-6 6-6"/>`),
  chevronRight: svgWrap(`<path d="m9 18 6-6-6-6"/>`),
  edit: svgWrap(
    `<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>`,
  ),
  trophy: svgWrap(
    `<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4z" fill="currentColor" fill-opacity="0.2"/><path d="M7 6H4v2a3 3 0 0 0 3 3"/><path d="M17 6h3v2a3 3 0 0 1-3 3"/>`,
  ),
  news: svgWrap(
    `<path d="M4 5h13v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5z"/><path d="M17 9h3v8a2 2 0 0 1-2 2h-1"/><path d="M7.5 9h6"/><path d="M7.5 13h6"/><path d="M7.5 16.5h4"/>`,
  ),
  star: svgWrap(
    `<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3z" fill="currentColor" fill-opacity="0.22"/>`,
  ),
  check: svgWrap(`<path d="m5 12.5 4.5 4.5L19 7.5"/>`),
  lock: svgWrap(
    `<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor" fill-opacity="0.18"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1" fill="currentColor"/>`,
  ),
} as const;

export type IconName = keyof typeof ICON;

export function renderDrinkSvg(
  vessel: DrinkVessel,
  primaryColor: string,
  accentColor: string,
  temperature: 'cold' | 'hot' | 'cosmic',
  locked = false,
): string {
  const fillPrimary = locked ? '#334155' : primaryColor;
  const fillAccent = locked ? '#64748b' : accentColor;
  const stroke = '#0f172a';
  const badgeColor =
    locked ? '#475569' : temperature === 'hot' ? '#ea580c' : temperature === 'cosmic' ? '#9333ea' : '#0284c7';

  if (vessel === 'short_can') {
    return `<svg class="jh-drink-svg" viewBox="0 0 36 44" fill="none" aria-hidden="true">
      <rect x="8" y="11" width="20" height="27" rx="4" fill="${fillPrimary}" stroke="${stroke}" stroke-width="2.2"/>
      <rect x="9.5" y="8.5" width="17" height="3.5" rx="1.5" fill="#cbd5e1" stroke="${stroke}" stroke-width="1.6"/>
      <rect x="10" y="19" width="16" height="8" rx="1.5" fill="${fillAccent}" opacity="0.9"/>
      <rect x="11" y="13" width="4" height="20" rx="2" fill="#ffffff" opacity="0.22"/>
      <circle cx="27" cy="11" r="4" fill="${badgeColor}" stroke="#ffffff" stroke-width="1.5"/>
    </svg>`;
  }

  if (vessel === 'tall_can') {
    return `<svg class="jh-drink-svg" viewBox="0 0 36 44" fill="none" aria-hidden="true">
      <rect x="9" y="6" width="18" height="33" rx="4" fill="${fillPrimary}" stroke="${stroke}" stroke-width="2.2"/>
      <rect x="10.5" y="3.5" width="15" height="3.5" rx="1.5" fill="#e2e8f0" stroke="${stroke}" stroke-width="1.6"/>
      <path d="M10 22 L26 16 L26 24 L10 30 Z" fill="${fillAccent}" opacity="0.92"/>
      <rect x="11.5" y="8" width="3.5" height="27" rx="1.7" fill="#ffffff" opacity="0.24"/>
      <circle cx="27" cy="9" r="4" fill="${badgeColor}" stroke="#ffffff" stroke-width="1.5"/>
    </svg>`;
  }

  if (vessel === 'pet_bottle') {
    return `<svg class="jh-drink-svg" viewBox="0 0 36 44" fill="none" aria-hidden="true">
      <rect x="14" y="3" width="8" height="4.5" rx="1.4" fill="${fillAccent}" stroke="${stroke}" stroke-width="1.8"/>
      <path d="M13.5 7.5h9l3.5 6.5v22a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V14l3.5-6.5z" fill="${fillPrimary}" stroke="${stroke}" stroke-width="2.2"/>
      <rect x="10" y="18" width="16" height="10" fill="${fillAccent}" opacity="0.9"/>
      <rect x="12.5" y="10" width="3" height="24" rx="1.5" fill="#ffffff" opacity="0.25"/>
      <circle cx="27" cy="11" r="4" fill="${badgeColor}" stroke="#ffffff" stroke-width="1.5"/>
    </svg>`;
  }

  // crystal_flask
  return `<svg class="jh-drink-svg" viewBox="0 0 36 44" fill="none" aria-hidden="true">
    <path d="M14 4h8l1.5 5 5.5 10.5-3.5 17.5a2 2 0 0 1-2 1.8h-11a2 2 0 0 1-2-1.8L7 19.5 12.5 9 14 4z" fill="${fillPrimary}" stroke="${stroke}" stroke-width="2.2"/>
    <ellipse cx="18" cy="24" rx="7" ry="4" fill="${fillAccent}" opacity="0.72"/>
    <circle cx="18" cy="24" r="3" fill="#ffffff" opacity="0.88"/>
    <rect x="14.5" y="2.5" width="7" height="3" rx="1.2" fill="#e2e8f0" stroke="${stroke}" stroke-width="1.5"/>
    <circle cx="27" cy="10" r="4" fill="${badgeColor}" stroke="#ffffff" stroke-width="1.5"/>
  </svg>`;
}
