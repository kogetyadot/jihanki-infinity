import * as THREE from 'three';
import { DRINKS } from '../data/catalog';
import { DrinkDef, DrinkId } from '../types/game';
import { createSeededRandom } from '../utils/random';

export interface ProceduralTextureBundle {
  tempColdTex: THREE.CanvasTexture;
  tempHotTex: THREE.CanvasTexture;
  tempCosmicTex: THREE.CanvasTexture;
  tempAtlasTex: THREE.CanvasTexture;
  ledDisplayTex: THREE.CanvasTexture;
  drinkLabelAtlas: THREE.CanvasTexture;
  roadMarkingTex: THREE.CanvasTexture;
  plaqueTex: THREE.CanvasTexture;
  signboardTex: THREE.CanvasTexture;
  canopyTex: THREE.CanvasTexture;
  canopyFutureTex: THREE.CanvasTexture;
  priceTagTex: THREE.CanvasTexture;
  icReaderTex: THREE.CanvasTexture;
  hopperGlassTex: THREE.CanvasTexture;
  displayBackTex: THREE.CanvasTexture;
  facadeAtlasTex: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  skyDayTex: THREE.CanvasTexture;
  skyCosmicTex: THREE.CanvasTexture;
  asphaltTex: THREE.CanvasTexture;
  sidewalkTex: THREE.CanvasTexture;
  posterTex: THREE.CanvasTexture;
  ledState: { mainText: string; subText: string; accentHex: string };
  setMaxAnisotropy: (maxAniso?: number, isMobile?: boolean) => void;
  dispose: () => void;
}

let currentMaxAnisotropy = 4;
const cachedTextures = new Set<THREE.CanvasTexture>();

export function setMaxAnisotropy(maxAniso = 4, isMobile = false): void {
  const targetAniso = Math.max(1, Math.min(isMobile ? 4 : 8, maxAniso));
  currentMaxAnisotropy = targetAniso;
  for (const tex of cachedTextures) {
    if (tex.anisotropy !== targetAniso) {
      tex.anisotropy = targetAniso;
      tex.needsUpdate = true;
    }
  }
}

const DRINK_INDEX_MAP = new Map<DrinkId, number>(
  DRINKS.map((drink, index) => [drink.id, index]),
);

export function getDrinkAtlasIndex(drinkId: DrinkId): number {
  return DRINK_INDEX_MAP.get(drinkId) ?? 0;
}

export function getDrinkAtlasCell(drinkId: DrinkId): [number, number] {
  const index = getDrinkAtlasIndex(drinkId);
  return [index % 4, Math.floor(index / 4)];
}

export function applyDrinkAtlasUvToGeometry(
  geometry: THREE.BufferGeometry,
  drinkId: DrinkId,
): THREE.BufferGeometry {
  const uv = geometry.getAttribute('uv');
  if (!uv) return geometry;
  const [col, row] = getDrinkAtlasCell(drinkId);
  const scale = 0.242;
  const uOff = col * 0.25 + 0.004;
  const vOff = 1.0 - (row + 1) * 0.25 + 0.004;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, uv.getX(i) * scale + uOff, uv.getY(i) * scale + vOff);
  }
  uv.needsUpdate = true;
  return geometry;
}

function makeCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
} {
  if (typeof document === 'undefined') {
    return {
      canvas: { width, height } as unknown as HTMLCanvasElement,
      ctx: null,
    };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  return { canvas, ctx };
}

function makeTexture(
  canvas: HTMLCanvasElement,
  options?: {
    repeatX?: number;
    repeatY?: number;
    wrap?: THREE.Wrapping;
    srgb?: boolean;
  },
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options?.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.anisotropy = currentMaxAnisotropy;
  const wrap = options?.wrap ?? THREE.ClampToEdgeWrapping;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  if (options?.repeatX !== undefined || options?.repeatY !== undefined) {
    tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  }
  tex.needsUpdate = true;
  cachedTextures.add(tex);
  return tex;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawTempBar(
  ctx: CanvasRenderingContext2D,
  yOffset: number,
  label: string,
  topHex: string,
  bottomHex: string,
  borderHex: string,
  badgeType: 'cold' | 'hot' | 'cosmic',
): void {
  ctx.save();
  ctx.translate(0, yOffset);

  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.5, bottomHex);
  grad.addColorStop(1, topHex);
  drawRoundedRect(ctx, 3, 3, 250, 58, 12);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 3;
  ctx.strokeStyle = borderHex;
  ctx.stroke();

  // Glossy top highlight strip
  drawRoundedRect(ctx, 8, 6, 240, 18, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.24)';
  ctx.fill();

  // Decorative micro icon on left & right
  ctx.fillStyle = '#ffffff';
  for (const cx of [26, 230]) {
    ctx.save();
    ctx.translate(cx, 32);
    if (badgeType === 'cold') {
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.2;
      for (let a = 0; a < 3; a += 1) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(-9, 0);
        ctx.lineTo(9, 0);
        ctx.stroke();
      }
    } else if (badgeType === 'hot') {
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 2.2;
      for (let s = -5; s <= 5; s += 5) {
        ctx.beginPath();
        ctx.moveTo(s, 8);
        ctx.bezierCurveTo(s - 3, 2, s + 3, -2, s, -8);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const rad = i % 2 === 0 ? 9 : 3.5;
        const ang = (i * Math.PI) / 4;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.font = '900 26px "M PLUS Rounded 1c", "Hiragino Kaku Gothic ProN", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillText(label, 129, 35);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, 128, 33);

  ctx.restore();
}

function createTempBarTexture(
  label: string,
  topHex: string,
  bottomHex: string,
  borderHex: string,
  badgeType: 'cold' | 'hot' | 'cosmic',
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 64);
  if (ctx) {
    drawTempBar(ctx, 0, label, topHex, bottomHex, borderHex, badgeType);
  }
  return makeTexture(canvas);
}

function createTempAtlasTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 256);
    drawTempBar(ctx, 0, 'つめた〜い', '#0284c7', '#0369a1', '#e0f2fe', 'cold');
    drawTempBar(ctx, 80, 'あたたか〜い', '#dc2626', '#991b1b', '#fee2e2', 'hot');
    drawTempBar(ctx, 160, 'COSMIC ∞', '#7c3aed', '#4c1d95', '#f0abfc', 'cosmic');
  }
  return makeTexture(canvas);
}

function drawLedCanvas(
  canvas: HTMLCanvasElement,
  mainText: string,
  subText: string,
  accentHex: string,
): void {
  const ctx = canvas?.getContext?.('2d');
  if (!ctx) return;

  // Deep recessed display glass
  ctx.fillStyle = '#071018';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle inner bezel
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

  // Faint dot-matrix ghost background
  ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
  for (let gx = 14; gx < canvas.width - 10; gx += 12) {
    for (let gy = 14; gy < canvas.height - 10; gy += 12) {
      ctx.fillRect(gx, gy, 3, 3);
    }
  }

  // Sub-status bar at top
  ctx.font = '700 16px "M PLUS Rounded 1c", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(subText, 16, 12);

  // Main bright glowing 7-seg style readout
  ctx.font = '900 42px "M PLUS Rounded 1c", monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.shadowColor = accentHex;
  ctx.shadowBlur = 12;
  ctx.fillStyle = accentHex;
  ctx.fillText(mainText, canvas.width - 16, canvas.height - 10);
  ctx.shadowBlur = 0;
}

export function updateLedDisplayTexture(
  bundle: ProceduralTextureBundle,
  mainText: string,
  subText: string,
  accentHex = '#38bdf8',
): void {
  if (
    bundle.ledState.mainText === mainText &&
    bundle.ledState.subText === subText &&
    bundle.ledState.accentHex === accentHex
  ) {
    return;
  }
  bundle.ledState.mainText = mainText;
  bundle.ledState.subText = subText;
  bundle.ledState.accentHex = accentHex;
  drawLedCanvas(bundle.ledDisplayTex.image as HTMLCanvasElement, mainText, subText, accentHex);
  bundle.ledDisplayTex.needsUpdate = true;
}

const DRINK_BADGE_MAP: Record<DrinkId, string> = {
  coffee_black: '深煎珈琲',
  cider_spark: '富士ｻｲﾀﾞｰ',
  corn_soup: 'POTAGE',
  green_tea: '特選翠茶',
  craft_cola: 'CRAFT',
  matcha_latte: '宇治抹茶',
  energy_gold: 'GIGA⚡',
  nano_electrolyte: 'NANO H2O',
  plasma_tea: 'PLASMA',
  zero_g_soda: 'ZERO-G',
  starlight_elixir: 'STAR★',
  chronos_brew: 'CHRONOS',
  nebula_ramune: 'NEBULA',
  quantum_espresso: 'QUANTUM',
  aurora_nectar: 'AURORA',
  galaxy_drop: '∞ 銀漢',
};

function drawDrinkCell(
  ctx: CanvasRenderingContext2D,
  drink: DrinkDef,
  x: number,
  y: number,
  size: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();

  // Base label color
  ctx.fillStyle = drink.primaryColor;
  ctx.fillRect(x, y, size, size);

  // Subtle vertical cylinder shading
  const shade = ctx.createLinearGradient(x, y, x + size, y);
  shade.addColorStop(0, 'rgba(0,0,0,0.22)');
  shade.addColorStop(0.28, 'rgba(255,255,255,0.18)');
  shade.addColorStop(0.65, 'rgba(0,0,0,0.0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = shade;
  ctx.fillRect(x, y, size, size);

  // Diagonal accent ribbons
  ctx.fillStyle = drink.accentColor;
  ctx.beginPath();
  ctx.moveTo(x, y + size * 0.56);
  ctx.lineTo(x + size, y + size * 0.34);
  ctx.lineTo(x + size, y + size * 0.48);
  ctx.lineTo(x, y + size * 0.70);
  ctx.closePath();
  ctx.fill();

  // Bold crest band in middle
  drawRoundedRect(ctx, x + 22, y + size * 0.32, size - 44, size * 0.32, 18);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = drink.accentColor;
  ctx.stroke();

  // Era / temperature sparkles for cosmic/high-era drinks
  if (drink.temperature === 'cosmic' || drink.era >= 4) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let s = 0; s < 8; s += 1) {
      const sx = x + 24 + ((s * 31) % (size - 48));
      const sy = y + 48 + ((s * 53) % (size - 96));
      ctx.beginPath();
      ctx.arc(sx, sy, 2.5 + (s % 2) * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crisp Japanese/English badge text
  const badge = DRINK_BADGE_MAP[drink.id] ?? drink.shortName;
  ctx.font = '900 32px "M PLUS Rounded 1c", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(badge, x + size * 0.5, y + size * 0.45);

  ctx.font = '700 18px "M PLUS Rounded 1c", sans-serif';
  ctx.fillStyle = drink.accentColor;
  const tempTag =
    drink.temperature === 'cold'
      ? 'ICE COLD'
      : drink.temperature === 'hot'
        ? 'HOT BREW'
        : 'COSMIC ∞';
  ctx.fillText(tempTag, x + size * 0.5, y + size * 0.57);

  // Top cap / aluminum rim (top 14% because canvas top -> UV top after flipY)
  const capH = size * 0.14;
  const topGrad = ctx.createLinearGradient(x, y, x, y + capH);
  if (drink.vessel === 'pet_bottle') {
    topGrad.addColorStop(0, drink.accentColor);
    topGrad.addColorStop(0.75, drink.primaryColor);
    topGrad.addColorStop(1, '#e2e8f0');
  } else if (drink.vessel === 'crystal_flask') {
    topGrad.addColorStop(0, '#f8fafc');
    topGrad.addColorStop(0.6, '#c4b5fd');
    topGrad.addColorStop(1, '#6366f1');
  } else {
    topGrad.addColorStop(0, '#f1f5f9');
    topGrad.addColorStop(0.55, '#cbd5e1');
    topGrad.addColorStop(1, '#64748b');
  }
  ctx.fillStyle = topGrad;
  ctx.fillRect(x, y, size, capH);

  // Bottom aluminum/glass base (bottom 12%)
  const botH = size * 0.12;
  const botGrad = ctx.createLinearGradient(x, y + size - botH, x, y + size);
  botGrad.addColorStop(0, '#94a3b8');
  botGrad.addColorStop(0.5, '#e2e8f0');
  botGrad.addColorStop(1, '#475569');
  ctx.fillStyle = botGrad;
  ctx.fillRect(x, y + size - botH, size, botH);

  ctx.restore();
}

function createDrinkLabelAtlas(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 1024);
  if (ctx) {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < DRINKS.length && i < 16; i += 1) {
      const col = i % 4;
      const row = Math.floor(i / 4);
      drawDrinkCell(ctx, DRINKS[i], col * 256, row * 256, 256);
    }
  }
  return makeTexture(canvas);
}

function createRoadMarkingTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);

    // Crisp Japanese crosswalk stripes (lower half)
    ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
    for (let i = 0; i < 6; i += 1) {
      const x = 34 + i * 80;
      ctx.fillRect(x, 290, 44, 180);
    }

    // Stop line + subtle Japanese diamond road mark
    ctx.fillRect(28, 224, 456, 18);

    // Road center yellow dashed line
    ctx.fillStyle = 'rgba(250, 204, 21, 0.9)';
    ctx.fillRect(24, 96, 180, 14);
    ctx.fillRect(308, 96, 180, 14);

    // Subtle weathered speckles over road paint
    const rng = createSeededRandom(91);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.25)';
    for (let s = 0; s < 420; s += 1) {
      ctx.fillRect(rng() * 512, rng() * 512, 3, 2);
    }
  }
  return makeTexture(canvas);
}

function createPlaqueTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 256);
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 256);
    grad.addColorStop(0, '#92400e');
    grad.addColorStop(0.3, '#f59e0b');
    grad.addColorStop(0.55, '#fef3c7');
    grad.addColorStop(0.8, '#d97706');
    grad.addColorStop(1, '#78350f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, 488, 232);
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, 464, 208);

    // Corner rivets
    for (const [rx, ry] of [
      [38, 38],
      [474, 38],
      [38, 218],
      [474, 218],
    ]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#78350f';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(rx - 2, ry - 2, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#fde68a';
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#451a03';
    ctx.font = '900 32px "M PLUS Rounded 1c", serif';
    ctx.fillText('FOUNDING UNIT No.01', 256, 94);
    ctx.font = '800 24px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('創業一号機・永久記念銘板', 256, 152);
    ctx.font = '700 16px monospace';
    ctx.fillText('★ EST. AKEBONO CORNER ★', 256, 196);
  }
  return makeTexture(canvas);
}

function createSignboardTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 512);
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 512);

    // Red & Blue Japanese drink header stripes
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(10, 10, 236, 96);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(10, 406, 236, 96);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 500);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 36px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('24H', 128, 58);

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 54px "M PLUS Rounded 1c", sans-serif';
    const chars = ['自', '動', '販', '売', '機'];
    for (let i = 0; i < chars.length; i += 1) {
      ctx.fillText(chars[i], 128, 148 + i * 54);
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 32px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('冷・温', 128, 454);
  }
  return makeTexture(canvas);
}

function createCanopyTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 128);
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, '#0284c7');
    grad.addColorStop(0.5, '#0f172a');
    grad.addColorStop(1, '#dc2626');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 116);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fde047';
    ctx.font = '900 36px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('JIHANKI ∞ DRINK', 256, 48);
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '800 22px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('つめた〜い  ●  あたたか〜い', 256, 92);
  }
  return makeTexture(canvas);
}

function createCanopyFutureTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 128);
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, '#0891b2');
    grad.addColorStop(0.5, '#0f172a');
    grad.addColorStop(1, '#7e22ce');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);

    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 116);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#67e8f9';
    ctx.font = '900 34px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('JIHANKI ∞ QUANTUM', 256, 48);
    ctx.fillStyle = '#f0abfc';
    ctx.font = '800 20px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('CRYO COLD  ✦  HYPER COSMIC', 256, 92);
  }
  return makeTexture(canvas);
}

function createPriceTagTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 64);
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, '#f8fafc');
    grad.addColorStop(1, '#dbe4ef');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 64);

    // Crisp outer metal tag frame
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);

    // Left dark micro-LED badge housing with subtle cold/hot indicator dots
    drawRoundedRect(ctx, 10, 10, 48, 44, 8);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    // Subtle blue (cold) & red (hot) LED indicator dots
    ctx.beginPath();
    ctx.arc(24, 32, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = '#0ea5e9';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(22, 30, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#e0f2fe';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(44, 32, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(42, 30, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fee2e2';
    ctx.fill();

    // Crisp ¥ currency glyph
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 38px "M PLUS Rounded 1c", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('¥', 70, 34);

    // Segmented price bar graphic (reads cleanly at any Era price)
    const barPositions = [110, 146, 182, 218];
    for (let i = 0; i < barPositions.length; i += 1) {
      const bx = barPositions[i];
      drawRoundedRect(ctx, bx, 17, 24, 18, 4);
      ctx.fillStyle = i < 3 ? '#1e293b' : '#475569';
      ctx.fill();
    }
    // Crisp accent rule under price bar
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(110, 42, 132, 6);
  }
  return makeTexture(canvas);
}

function createIcReaderTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 160);
  if (ctx) {
    ctx.fillStyle = '#14171f';
    ctx.fillRect(0, 0, 128, 160);

    // Outer metallic bevel
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 120, 152);

    // Glowing cyan contactless pad
    const padGrad = ctx.createLinearGradient(0, 18, 0, 136);
    padGrad.addColorStop(0, '#22d3ee');
    padGrad.addColorStop(0.5, '#0284c7');
    padGrad.addColorStop(1, '#0369a1');
    drawRoundedRect(ctx, 16, 16, 96, 114, 12);
    ctx.fillStyle = padGrad;
    ctx.fill();
    ctx.strokeStyle = '#a5f3fc';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Contactless wave icon
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    for (let r = 10; r <= 28; r += 9) {
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(54, 70, r, -Math.PI * 0.35, Math.PI * 0.35);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(44, 70, 5, 0, Math.PI * 2);
    ctx.fill();

    // IC label
    ctx.font = '900 18px "M PLUS Rounded 1c", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('IC TOUCH', 64, 142);
  }
  return makeTexture(canvas);
}

function createHopperGlassTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);

    // Subtle cool cyan glass body tint
    ctx.fillStyle = 'rgba(165, 243, 252, 0.16)';
    ctx.fillRect(0, 0, 128, 128);

    // Diagonal faint acrylic specular sheen
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(44, 0);
    ctx.lineTo(0, 44);
    ctx.lineTo(0, 16);
    ctx.closePath();
    ctx.fill();

    // Crisp cyan-tinted glass rim frame around every edge
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.82)';
    ctx.lineWidth = 9;
    ctx.strokeRect(4.5, 4.5, 119, 119);

    ctx.strokeStyle = 'rgba(224, 242, 254, 0.90)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(10, 10, 108, 108);
  }
  return makeTexture(canvas);
}

function createDisplayBackTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  if (ctx) {
    // Cool recessed metallic off-white (#d9e2ec) with subtle top warm-white glow
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#f7f4ec');
    grad.addColorStop(0.22, '#e2e9f1');
    grad.addColorStop(0.65, '#d9e2ec');
    grad.addColorStop(1.0, '#c6d2df');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle vertical metallic paneling lines
    ctx.fillStyle = 'rgba(100, 116, 139, 0.10)';
    for (let x = 16; x < 256; x += 32) {
      ctx.fillRect(x, 0, 2, 256);
    }

    // Soft top warm-white showcase light bar bloom
    const bloom = ctx.createLinearGradient(0, 0, 0, 56);
    bloom.addColorStop(0, 'rgba(255, 248, 225, 0.65)');
    bloom.addColorStop(1, 'rgba(255, 248, 225, 0.0)');
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, 256, 56);
  }
  return makeTexture(canvas);
}

function createFacadeAtlasTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 512);
  if (ctx) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 1024, 512);

    // Quadrant 0 (Top-Left: 0..512, 0..256): Striped Awning & Corner Shop Sign
    for (let i = 0; i < 12; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#fef2f2';
      ctx.fillRect(i * 43, 0, 43, 116);
    }
    ctx.fillStyle = '#14532d';
    ctx.fillRect(0, 116, 512, 140);
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 126, 492, 120);
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 42px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('喫茶・たばこ あけぼの', 256, 186);

    // Quadrant 1 (Top-Right: 512..1024, 0..256): Station Timetable & Arcade Banner
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(512, 0, 512, 256);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(522, 12, 492, 76);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px "M PLUS Rounded 1c", sans-serif';
    ctx.fillText('北口改札・時刻表', 768, 50);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 22px monospace';
    ctx.fillText('08:05 EXPRESS  ▶  PLATFORM 1', 768, 134);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('08:12 LOCAL    ▶  PLATFORM 2', 768, 182);
    ctx.fillStyle = '#4ade80';
    ctx.fillText('08:20 RAPID    ▶  ON TIME', 768, 224);

    // Quadrant 2 (Bottom-Left: 0..512, 256..512): Drone Helipad H & Hazard Ring
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 256, 512, 256);
    // Yellow-black hazard border
    for (let i = 0; i < 16; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#0f172a';
      ctx.fillRect(i * 32, 256, 32, 22);
      ctx.fillRect(i * 32, 490, 32, 22);
    }
    ctx.beginPath();
    ctx.arc(256, 384, 88, 0, Math.PI * 2);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.font = '900 112px sans-serif';
    ctx.fillText('H', 256, 390);

    // Quadrant 3 (Bottom-Right: 512..1024, 256..512): City Skyscraper Lit Window Grid
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(512, 256, 512, 256);
    const rng = createSeededRandom(314);
    for (let row = 0; row < 6; row += 1) {
      for (let col = 0; col < 10; col += 1) {
        const wx = 528 + col * 48;
        const wy = 272 + row * 39;
        const lit = rng() > 0.35;
        ctx.fillStyle = lit
          ? rng() > 0.5
            ? '#fde68a'
            : '#7dd3fc'
          : '#1e293b';
        ctx.fillRect(wx, wy, 32, 24);
      }
    }
  }
  return makeTexture(canvas);
}

function createContactShadowTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(6, 10, 20, 0.55)');
    grad.addColorStop(0.55, 'rgba(6, 10, 20, 0.25)');
    grad.addColorStop(1, 'rgba(6, 10, 20, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  return makeTexture(canvas);
}

function createSkyDayFallbackTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 512);
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#2563eb');
    grad.addColorStop(0.48, '#60a5fa');
    grad.addColorStop(0.78, '#bae6fd');
    grad.addColorStop(1, '#fed7aa');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    // Stylized puffy Tokyo clouds
    const rng = createSeededRandom(21);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    for (let c = 0; c < 18; c += 1) {
      const cx = rng.range(40, 980);
      const cy = rng.range(120, 320);
      const rx = rng.range(36, 95);
      const ry = rng.range(16, 36);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return makeTexture(canvas);
}

function createSkyCosmicFallbackTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 512);
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#070417');
    grad.addColorStop(0.5, '#1e1b4b');
    grad.addColorStop(0.85, '#312e81');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    // Aurora glow ribbon
    const aurora = ctx.createRadialGradient(540, 220, 20, 540, 220, 380);
    aurora.addColorStop(0, 'rgba(168, 85, 247, 0.42)');
    aurora.addColorStop(0.5, 'rgba(6, 182, 212, 0.2)');
    aurora.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = aurora;
    ctx.fillRect(0, 0, 1024, 512);

    // Crisp starfield
    const rng = createSeededRandom(777);
    for (let s = 0; s < 260; s += 1) {
      const sx = rng() * 1024;
      const sy = rng() * 480;
      const sr = rng() > 0.88 ? 2.2 : 1.1;
      ctx.fillStyle = rng() > 0.7 ? '#bae6fd' : '#ffffff';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return makeTexture(canvas);
}

function createAsphaltFallbackTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  if (ctx) {
    ctx.fillStyle = '#2d333f';
    ctx.fillRect(0, 0, 512, 512);
    const rng = createSeededRandom(404);
    for (let i = 0; i < 4200; i += 1) {
      const v = Math.floor(rng.range(28, 72));
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
      ctx.fillRect(rng() * 512, rng() * 512, 3, 3);
    }
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 2;
    for (let c = 0; c < 6; c += 1) {
      ctx.beginPath();
      let cx = rng() * 512;
      let cy = rng() * 512;
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 6; s += 1) {
        cx += rng.range(-36, 36);
        cy += rng.range(-36, 36);
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  }
  return makeTexture(canvas, {
    wrap: THREE.RepeatWrapping,
    repeatX: 3,
    repeatY: 2,
  });
}

function createSidewalkFallbackTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  if (ctx) {
    ctx.fillStyle = '#b4b8bf';
    ctx.fillRect(0, 0, 512, 512);

    const tileW = 64;
    const tileH = 64;
    const rng = createSeededRandom(505);
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const shade = Math.floor(rng.range(168, 202));
        ctx.fillStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
        const x = col * tileW + 2;
        const y = row * tileH + 2;
        ctx.fillRect(x, y, tileW - 4, tileH - 4);
      }
    }

    // Subtle grit
    ctx.fillStyle = 'rgba(30, 41, 59, 0.08)';
    for (let i = 0; i < 1200; i += 1) {
      ctx.fillRect(rng() * 512, rng() * 512, 2, 2);
    }
  }
  return makeTexture(canvas, {
    wrap: THREE.RepeatWrapping,
    repeatX: 12,
    repeatY: 8,
  });
}

function createPosterFallbackTex(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 512);
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 1024, 512);

    const posters = [
      { bg: '#0ea5e9', accent: '#fef08a', title: '富士サイダー', sub: '爽快炭酸!' },
      { bg: '#451a03', accent: '#f59e0b', title: '深煎り珈琲', sub: '朝の一本' },
      { bg: '#16a34a', accent: '#dcfce7', title: '特選緑茶 翠', sub: '一番茶使用' },
      { bg: '#6d28d9', accent: '#67e8f9', title: 'JIHANKI ∞', sub: 'COSMIC DRINK' },
    ];
    for (let i = 0; i < 4; i += 1) {
      const px = (i % 2) * 512 + 16;
      const py = Math.floor(i / 2) * 256 + 12;
      const pw = 480;
      const ph = 232;
      const p = posters[i];
      ctx.fillStyle = p.bg;
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 6;
      ctx.strokeRect(px + 6, py + 6, pw - 12, ph - 12);

      ctx.beginPath();
      ctx.arc(px + pw * 0.28, py + ph * 0.5, 64, 0, Math.PI * 2);
      ctx.fillStyle = p.accent;
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 36px "M PLUS Rounded 1c", sans-serif';
      ctx.fillText(p.title, px + pw * 0.66, py + ph * 0.42);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 24px "M PLUS Rounded 1c", sans-serif';
      ctx.fillText(p.sub, px + pw * 0.66, py + ph * 0.64);
    }
  }
  return makeTexture(canvas);
}

export async function upgradeCanvasTextureFromUrl(
  tex: THREE.CanvasTexture,
  url: string,
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return false;
  }
  return new Promise<boolean>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = tex.image as HTMLCanvasElement;
      const ctx = canvas?.getContext?.('2d');
      if (ctx && img.naturalWidth > 0 && img.naturalHeight > 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        tex.needsUpdate = true;
        resolve(true);
      } else {
        resolve(false);
      }
    };
    img.onerror = () => {
      resolve(false);
    };
    img.src = url;
  });
}

export function createProceduralTextures(): ProceduralTextureBundle {
  const tempColdTex = createTempBarTexture('つめた〜い', '#0284c7', '#0369a1', '#e0f2fe', 'cold');
  const tempHotTex = createTempBarTexture('あたたか〜い', '#dc2626', '#991b1b', '#fee2e2', 'hot');
  const tempCosmicTex = createTempBarTexture('COSMIC ∞', '#7c3aed', '#4c1d95', '#f0abfc', 'cosmic');
  const tempAtlasTex = createTempAtlasTex();

  const ledCanvasInfo = makeCanvas(256, 96);
  drawLedCanvas(ledCanvasInfo.canvas, '¥130', 'READY • 01', '#38bdf8');
  const ledDisplayTex = makeTexture(ledCanvasInfo.canvas);

  const drinkLabelAtlas = createDrinkLabelAtlas();
  const roadMarkingTex = createRoadMarkingTex();
  const plaqueTex = createPlaqueTex();
  const signboardTex = createSignboardTex();
  const canopyTex = createCanopyTex();
  const canopyFutureTex = createCanopyFutureTex();
  const priceTagTex = createPriceTagTex();
  const icReaderTex = createIcReaderTex();
  const hopperGlassTex = createHopperGlassTex();
  const displayBackTex = createDisplayBackTex();
  const facadeAtlasTex = createFacadeAtlasTex();
  const contactShadowTex = createContactShadowTex();
  const skyDayTex = createSkyDayFallbackTex();
  const skyCosmicTex = createSkyCosmicFallbackTex();
  const asphaltTex = createAsphaltFallbackTex();
  const sidewalkTex = createSidewalkFallbackTex();
  const posterTex = createPosterFallbackTex();

  const all = [
    tempColdTex,
    tempHotTex,
    tempCosmicTex,
    tempAtlasTex,
    ledDisplayTex,
    drinkLabelAtlas,
    roadMarkingTex,
    plaqueTex,
    signboardTex,
    canopyTex,
    canopyFutureTex,
    priceTagTex,
    icReaderTex,
    hopperGlassTex,
    displayBackTex,
    facadeAtlasTex,
    contactShadowTex,
    skyDayTex,
    skyCosmicTex,
    asphaltTex,
    sidewalkTex,
    posterTex,
  ];

  return {
    tempColdTex,
    tempHotTex,
    tempCosmicTex,
    tempAtlasTex,
    ledDisplayTex,
    drinkLabelAtlas,
    roadMarkingTex,
    plaqueTex,
    signboardTex,
    canopyTex,
    canopyFutureTex,
    priceTagTex,
    icReaderTex,
    hopperGlassTex,
    displayBackTex,
    facadeAtlasTex,
    contactShadowTex,
    skyDayTex,
    skyCosmicTex,
    asphaltTex,
    sidewalkTex,
    posterTex,
    ledState: { mainText: '¥130', subText: 'READY • 01', accentHex: '#38bdf8' },
    setMaxAnisotropy: (maxAniso = 4, isMobile = false) => {
      setMaxAnisotropy(maxAniso, isMobile);
    },
    dispose: () => {
      for (const tex of all) {
        cachedTextures.delete(tex);
        tex.dispose();
      }
    },
  };
}
