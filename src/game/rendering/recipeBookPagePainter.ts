import * as THREE from 'three';
import {
  CraftingStationDefinition,
  StationBookEmblemKind,
} from '../crafting/craftingStations';
import { StationRecipeBookEntry } from '../crafting/stationRecipeBook';

export interface BookSurfaceHandle {
  texture: THREE.Texture;
  canvas: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
  width: number;
  height: number;
  size: number;
  lastRenderKey: string;
  dispose: () => void;
}

const DISPLAY_FONT = '"Palatino Linotype", "Book Antiqua", Georgia, serif';
const UI_FONT = '"Inter", "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif';

function createNodeFallbackTexture(): THREE.DataTexture {
  const data = new Uint8Array([
    236, 222, 188, 255,
    228, 212, 176, 255,
    228, 212, 176, 255,
    236, 222, 188, 255,
  ]);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createReusableBookSurface(
  widthOrSize = 1536,
  heightOverride?: number,
): BookSurfaceHandle {
  const width = Math.max(64, Math.round(widthOrSize));
  const height = Math.max(64, Math.round(heightOverride ?? widthOrSize));

  if (typeof document === 'undefined') {
    const tex = createNodeFallbackTexture();
    return {
      texture: tex,
      canvas: null,
      ctx: null,
      width: 2,
      height: 2,
      size: 2,
      lastRenderKey: '',
      dispose: () => tex.dispose(),
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const tex = createNodeFallbackTexture();
    return {
      texture: tex,
      canvas: null,
      ctx: null,
      width: 2,
      height: 2,
      size: 2,
      lastRenderKey: '',
      dispose: () => tex.dispose(),
    };
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 16;

  return {
    texture,
    canvas,
    ctx,
    width,
    height,
    size: height,
    lastRenderKey: '',
    dispose: () => {
      texture.dispose();
    },
  };
}

export function markBookSurfaceUpdated(surface: BookSurfaceHandle): void {
  surface.texture.needsUpdate = true;
}

function hexToCss(hex: number, alpha = 1): string {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shadeHex(hex: number, factor: number): number {
  const r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 0xff) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 0xff) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((hex & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 4,
): number {
  const words = text.split(/\s+/);
  let line = '';
  let curY = y;
  let lineCount = 0;

  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, curY);
      curY += lineHeight;
      line = words[i];
      lineCount++;
      if (lineCount >= maxLines - 1) {
        const remaining = [line, ...words.slice(i + 1)].join(' ');
        let clipped = remaining;
        while (clipped.length > 4 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        ctx.fillText(clipped === remaining ? clipped : `${clipped}…`, x, curY);
        return curY + lineHeight;
      }
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

function drawStationEmblem(
  ctx: CanvasRenderingContext2D,
  emblem: StationBookEmblemKind,
  cx: number,
  cy: number,
  radius: number,
  strokeStyle: string,
  fillStyle: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = strokeStyle;
  ctx.fillStyle = fillStyle;
  ctx.lineWidth = Math.max(3, radius * 0.09);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.84, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(1.5, radius * 0.04);
  ctx.stroke();
  ctx.lineWidth = Math.max(3, radius * 0.09);

  const s = radius * 0.56;
  if (emblem === 'anvil_grid') {
    // Stylized anvil + 3x3 crossbars
    ctx.beginPath();
    ctx.moveTo(-s * 0.9, -s * 0.25);
    ctx.lineTo(s * 0.85, -s * 0.25);
    ctx.lineTo(s * 0.55, s * 0.15);
    ctx.lineTo(s * 0.35, s * 0.15);
    ctx.lineTo(s * 0.45, s * 0.65);
    ctx.lineTo(-s * 0.45, s * 0.65);
    ctx.lineTo(-s * 0.35, s * 0.15);
    ctx.lineTo(-s * 0.72, s * 0.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (emblem === 'campfire') {
    // Crossed firewood logs at base + roaring flame above
    ctx.beginPath();
    ctx.moveTo(-s * 0.78, s * 0.56);
    ctx.lineTo(s * 0.78, s * 0.22);
    ctx.moveTo(-s * 0.78, s * 0.22);
    ctx.lineTo(s * 0.78, s * 0.56);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.92);
    ctx.bezierCurveTo(s * 0.62, -s * 0.35, s * 0.56, s * 0.26, 0, s * 0.36);
    ctx.bezierCurveTo(-s * 0.56, s * 0.26, -s * 0.62, -s * 0.35, 0, -s * 0.92);
    ctx.fill();
    ctx.stroke();
  } else if (emblem === 'flame') {
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.95);
    ctx.bezierCurveTo(s * 0.75, -s * 0.25, s * 0.72, s * 0.65, 0, s * 0.85);
    ctx.bezierCurveTo(-s * 0.72, s * 0.65, -s * 0.75, -s * 0.25, 0, -s * 0.95);
    ctx.fill();
    ctx.stroke();
  } else if (emblem === 'alembic') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.22, -s * 0.85);
    ctx.lineTo(s * 0.22, -s * 0.85);
    ctx.lineTo(s * 0.22, -s * 0.25);
    ctx.lineTo(s * 0.72, s * 0.62);
    ctx.lineTo(-s * 0.72, s * 0.62);
    ctx.lineTo(-s * 0.22, -s * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (emblem === 'saw') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.85, s * 0.35);
    ctx.lineTo(s * 0.75, -s * 0.55);
    ctx.lineTo(s * 0.88, -s * 0.25);
    for (let t = 4; t >= 0; t--) {
      const f = t / 5;
      const bx = -s * 0.85 + f * s * 1.6;
      const by = s * 0.35 - f * s * 0.9 + 0.14 * s;
      ctx.lineTo(bx + s * 0.08, by + s * 0.14);
      ctx.lineTo(bx - s * 0.06, by);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (emblem === 'needle') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.65, s * 0.75);
    ctx.lineTo(s * 0.75, -s * 0.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.bezierCurveTo(-s * 0.65, s * 0.75, -s * 0.9, -s * 0.2, 0, -s * 0.1);
    ctx.bezierCurveTo(s * 0.7, 0, s * 0.4, s * 0.75, -s * 0.2, s * 0.85);
    ctx.stroke();
  } else {
    // Gear
    const teeth = 8;
    ctx.beginPath();
    for (let i = 0; i < teeth * 2; i++) {
      const a = (i / (teeth * 2)) * Math.PI * 2;
      const rr = i % 2 === 0 ? s * 0.88 : s * 0.62;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export function paintBookCoverCanvas(
  surface: BookSurfaceHandle,
  station: CraftingStationDefinition,
): void {
  const key = `cover:${station.type}:${station.bookTheme.coverColorHex}:${station.bookTheme.accentColorHex}`;
  if (surface.lastRenderKey === key || !surface.ctx) return;
  surface.lastRenderKey = key;

  const ctx = surface.ctx;
  const W = surface.width;
  const H = surface.height;
  const minDim = Math.min(W, H);
  const theme = station.bookTheme;

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, hexToCss(shadeHex(theme.coverColorHex, 1.08)));
  grad.addColorStop(0.55, hexToCss(theme.coverColorHex));
  grad.addColorStop(1, hexToCss(shadeHex(theme.coverColorHex, 0.72)));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle leather grain speckles
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  for (let i = 0; i < 420; i++) {
    const gx = ((i * 73 + 17) % 97) * (W / 97);
    const gy = ((i * 137 + 53) % 89) * (H / 89);
    ctx.fillRect(gx, gy, 4, 2);
  }

  // Spine crease strip on left side
  ctx.fillStyle = hexToCss(theme.spineColorHex, 0.9);
  ctx.fillRect(0, 0, W * 0.11, H);
  ctx.strokeStyle = hexToCss(theme.accentColorHex, 0.7);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W * 0.11, 0);
  ctx.lineTo(W * 0.11, H);
  ctx.stroke();

  // Embossed double metallic frame
  const pad = H * 0.065;
  ctx.strokeStyle = hexToCss(theme.accentColorHex, 0.92);
  ctx.lineWidth = minDim * 0.014;
  drawRoundedRect(ctx, W * 0.14, pad, W * 0.80, H - pad * 2, minDim * 0.03);
  ctx.stroke();

  ctx.strokeStyle = hexToCss(theme.accentColorHex, 0.55);
  ctx.lineWidth = minDim * 0.006;
  drawRoundedRect(
    ctx,
    W * 0.165,
    pad + H * 0.022,
    W * 0.75,
    H - pad * 2 - H * 0.044,
    minDim * 0.02,
  );
  ctx.stroke();

  // Center emblem
  drawStationEmblem(
    ctx,
    theme.emblemKind,
    W * 0.54,
    H * 0.43,
    minDim * 0.21,
    hexToCss(theme.accentColorHex),
    hexToCss(shadeHex(theme.coverColorHex, 0.65), 0.75),
  );

  // Title plaque
  ctx.fillStyle = 'rgba(20, 12, 8, 0.62)';
  drawRoundedRect(ctx, W * 0.19, H * 0.66, W * 0.70, H * 0.20, 16);
  ctx.fill();
  ctx.strokeStyle = hexToCss(theme.accentColorHex, 0.85);
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f5e8cb';
  ctx.font = `bold ${Math.round(minDim * 0.056)}px ${DISPLAY_FONT}`;
  ctx.fillText(station.shortName.toUpperCase(), W * 0.54, H * 0.732);

  ctx.fillStyle = hexToCss(theme.accentColorHex);
  ctx.font = `600 ${Math.round(minDim * 0.034)}px ${UI_FONT}`;
  ctx.fillText(theme.subtitle, W * 0.54, H * 0.806);

  markBookSurfaceUpdated(surface);
}

export function paintTurningLeafCanvas(
  surface: BookSurfaceHandle,
  station: CraftingStationDefinition,
): void {
  const key = `leaf:${station.type}`;
  if (surface.lastRenderKey === key || !surface.ctx) return;
  surface.lastRenderKey = key;

  const ctx = surface.ctx;
  const W = surface.width;
  const H = surface.height;
  const bg = ctx.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, '#c8b284');
  bg.addColorStop(0.14, '#efe2c3');
  bg.addColorStop(0.86, '#ecddba');
  bg.addColorStop(1, '#ccb586');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(42, 24, 12, 0.42)';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(W * 0.06, H * 0.05, W * 0.88, H * 0.90);

  // Faint hand-inked parchment lines so turning leaf feels authentic
  ctx.strokeStyle = 'rgba(38, 22, 12, 0.30)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 9; i++) {
    const yy = H * (0.14 + i * 0.085);
    ctx.beginPath();
    ctx.moveTo(W * 0.14, yy);
    ctx.lineTo(W * (0.72 + ((i * 19) % 14) * 0.01), yy);
    ctx.stroke();
  }
  markBookSurfaceUpdated(surface);
}

function paintParchmentBase(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  side: 'left' | 'right',
  accentHex: number,
): void {
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  if (side === 'left') {
    grad.addColorStop(0, '#ddcca8');
    grad.addColorStop(0.06, '#efe2c5');
    grad.addColorStop(0.86, '#f4ead1');
    grad.addColorStop(1, '#c9b285'); // Spine crease shadow
  } else {
    grad.addColorStop(0, '#c9b285'); // Spine crease shadow
    grad.addColorStop(0.12, '#f4ead1');
    grad.addColorStop(0.94, '#efe2c5');
    grad.addColorStop(1, '#ddcca8');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Very gentle organic paper warmth (kept faint so dark ink contrast stays >11:1)
  ctx.fillStyle = 'rgba(138, 98, 48, 0.045)';
  ctx.beginPath();
  ctx.arc(W * 0.24, H * 0.18, W * 0.18, 0, Math.PI * 2);
  ctx.arc(W * 0.78, H * 0.82, W * 0.20, 0, Math.PI * 2);
  ctx.fill();

  // Crisp double margin frame
  const mx = 52;
  const my = 52;
  ctx.strokeStyle = 'rgba(34, 18, 8, 0.72)';
  ctx.lineWidth = 5;
  ctx.strokeRect(mx, my, W - mx * 2, H - my * 2);

  ctx.strokeStyle = hexToCss(accentHex, 0.48);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(mx + 12, my + 12, W - (mx + 12) * 2, H - (my + 12) * 2);
}

function shortMaterialLabel(itemId: string | null): string {
  switch (itemId) {
    case 'wood_timber':
      return 'Madeira';
    case 'raw_iron':
      return 'Ferro';
    case 'forged_stone':
      return 'Pedra';
    case 'coal':
      return 'Carvão';
    case 'arcane_shard':
      return 'Arcano';
    case 'earth_soil':
      return 'Terra';
    case 'coastal_sand':
      return 'Areia';
    case 'river_gravel':
      return 'Cascalho';
    case 'wood_twigs':
      return 'Galhos';
    case 'plant_fiber':
      return 'Fibra';
    case 'dry_thatch':
      return 'Palha';
    case 'vine_rope':
      return 'Cipó';
    case 'tree_bark':
      return 'Casca';
    case 'tree_resin':
      return 'Resina';
    case 'wild_mushroom':
      return 'Cogumelo';
    case 'wild_berries':
      return 'Frutas';
    case 'wild_seeds':
      return 'Sementes';
    case 'medicinal_herb':
      return 'Erva';
    case 'flint':
      return 'Sílex';
    case 'raw_copper':
      return 'Cobre';
    case 'raw_tin':
      return 'Estanho';
    case 'raw_silver':
      return 'Prata';
    case 'raw_gold':
      return 'Ouro';
    case 'raw_quartz':
      return 'Quartzo';
    case 'sulfur':
      return 'Enxofre';
    case 'raw_meat':
      return 'Carne';
    case 'raw_hide':
      return 'Couro';
    case 'animal_bone':
      return 'Osso';
    case 'bird_feather':
      return 'Pena';
    case 'beast_fang':
      return 'Presa';
    case 'horn_antler':
      return 'Chifre';
    case 'animal_tendon':
      return 'Tendão';
    case 'creature_scale':
      return 'Escama';
    case 'raw_fish':
      return 'Peixe';
    case 'sea_kelp':
      return 'Alga';
    case 'seashell':
      return 'Concha';
    case 'river_pearl':
      return 'Pérola';
    case 'coral_fragment':
      return 'Coral';
    case 'aquatic_lotus':
      return 'Lótus';
    case 'amber_fossil':
      return 'Âmbar';
    case 'ember_core':
      return 'Ígneo';
    case 'abyssal_crystal':
      return 'Abissal';
    case 'ancient_relic_fragment':
      return 'Relíquia';
    case 'plant_cordage':
      return 'Corda';
    case 'tanned_leather':
      return 'Couro C.';
    case 'copper_ingot':
      return 'Ling.Cu';
    case 'bronze_ingot':
      return 'Ling.Br';
    case 'iron_ingot':
      return 'Ling.Fe';
    case 'silver_ingot':
      return 'Ling.Ag';
    case 'gold_ingot':
      return 'Ling.Au';
    case 'runesteel_ingot':
      return 'Aço Rún.';
    case 'alchemical_reagent':
      return 'Essência';
    default:
      return itemId ? itemId.slice(0, 7) : '';
  }
}

function drawHandSketchedMaterialIcon(
  ctx: CanvasRenderingContext2D,
  itemId: string,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  const r = size * 0.42;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2.4, size * 0.06);
  ctx.strokeStyle = '#1a0e07';

  if (itemId === 'wood_timber' || itemId === 'tree_bark' || itemId === 'wood_twigs') {
    ctx.fillStyle = itemId === 'tree_bark' ? '#6d4426' : '#8f5d32';
    drawRoundedRect(ctx, -r * 0.95, -r * 0.42, r * 1.9, r * 0.84, r * 0.18);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.12);
    ctx.lineTo(r * 0.65, -r * 0.12);
    ctx.moveTo(-r * 0.45, r * 0.16);
    ctx.lineTo(r * 0.48, r * 0.16);
    ctx.stroke();
  } else if (
    itemId === 'copper_ingot' ||
    itemId === 'bronze_ingot' ||
    itemId === 'iron_ingot' ||
    itemId === 'silver_ingot' ||
    itemId === 'gold_ingot' ||
    itemId === 'runesteel_ingot'
  ) {
    ctx.fillStyle =
      itemId === 'copper_ingot'
        ? '#c86d3b'
        : itemId === 'bronze_ingot'
          ? '#c48f3d'
          : itemId === 'silver_ingot'
            ? '#cbd5e1'
            : itemId === 'gold_ingot'
              ? '#eab308'
              : itemId === 'runesteel_ingot'
                ? '#38bdf8'
                : '#8391a3';
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, -r * 0.35);
    ctx.lineTo(r * 0.72, -r * 0.35);
    ctx.lineTo(r * 0.92, r * 0.38);
    ctx.lineTo(-r * 0.92, r * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, -r * 0.08);
    ctx.lineTo(r * 0.45, -r * 0.08);
    ctx.stroke();
  } else if (
    itemId === 'raw_iron' ||
    itemId === 'raw_copper' ||
    itemId === 'raw_tin' ||
    itemId === 'raw_silver' ||
    itemId === 'raw_gold' ||
    itemId === 'flint' ||
    itemId === 'sulfur'
  ) {
    ctx.fillStyle =
      itemId === 'raw_copper'
        ? '#b8683a'
        : itemId === 'raw_tin'
          ? '#8b939c'
          : itemId === 'raw_silver'
            ? '#cbd5e1'
            : itemId === 'raw_gold'
              ? '#eab308'
              : itemId === 'flint'
                ? '#475569'
                : itemId === 'sulfur'
                  ? '#eab308'
                  : '#7a8a9e';
    ctx.beginPath();
    ctx.moveTo(-r * 0.8, r * 0.45);
    ctx.lineTo(-r * 0.5, -r * 0.52);
    ctx.lineTo(r * 0.35, -r * 0.68);
    ctx.lineTo(r * 0.85, r * 0.12);
    ctx.lineTo(r * 0.25, r * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.35, -r * 0.2);
    ctx.lineTo(r * 0.25, r * 0.25);
    ctx.stroke();
  } else if (itemId === 'forged_stone' || itemId === 'river_gravel' || itemId === 'earth_soil' || itemId === 'coastal_sand') {
    ctx.fillStyle =
      itemId === 'earth_soil'
        ? '#7a5a3a'
        : itemId === 'coastal_sand'
          ? '#d6be86'
          : '#666d78';
    drawRoundedRect(ctx, -r * 0.82, -r * 0.65, r * 1.64, r * 1.3, r * 0.18);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.65, 0);
    ctx.lineTo(r * 0.65, 0);
    ctx.stroke();
  } else if (itemId === 'coal') {
    ctx.fillStyle = '#252b34';
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, r * 0.25);
    ctx.lineTo(-r * 0.45, -r * 0.65);
    ctx.lineTo(r * 0.4, -r * 0.55);
    ctx.lineTo(r * 0.75, r * 0.15);
    ctx.lineTo(0, r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (
    itemId === 'arcane_shard' ||
    itemId === 'raw_quartz' ||
    itemId === 'abyssal_crystal' ||
    itemId === 'amber_fossil' ||
    itemId === 'ember_core' ||
    itemId === 'ancient_relic_fragment'
  ) {
    ctx.fillStyle =
      itemId === 'raw_quartz'
        ? '#e2e8f0'
        : itemId === 'abyssal_crystal'
          ? '#0ea5e9'
          : itemId === 'amber_fossil'
            ? '#d97706'
            : itemId === 'ember_core'
              ? '#ea580c'
              : itemId === 'ancient_relic_fragment'
                ? '#0d9488'
                : '#249fd8';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.95);
    ctx.lineTo(r * 0.55, -r * 0.1);
    ctx.lineTo(r * 0.3, r * 0.88);
    ctx.lineTo(-r * 0.3, r * 0.88);
    ctx.lineTo(-r * 0.55, -r * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.95);
    ctx.lineTo(0, r * 0.88);
    ctx.stroke();
  } else if (
    itemId === 'plant_fiber' ||
    itemId === 'dry_thatch' ||
    itemId === 'vine_rope' ||
    itemId === 'plant_cordage' ||
    itemId === 'medicinal_herb' ||
    itemId === 'sea_kelp' ||
    itemId === 'aquatic_lotus'
  ) {
    ctx.fillStyle =
      itemId === 'dry_thatch'
        ? '#ca8a04'
        : itemId === 'aquatic_lotus'
          ? '#f472b6'
          : itemId === 'plant_cordage'
            ? '#b48b52'
            : '#2e8b57';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.46, r * 0.85, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.25, r * 0.55);
    ctx.lineTo(r * 0.25, -r * 0.55);
    ctx.stroke();
  } else if (
    itemId === 'raw_hide' ||
    itemId === 'tanned_leather' ||
    itemId === 'raw_meat' ||
    itemId === 'raw_fish'
  ) {
    ctx.fillStyle =
      itemId === 'raw_meat'
        ? '#b91c1c'
        : itemId === 'raw_fish'
          ? '#3b82f6'
          : itemId === 'tanned_leather'
            ? '#9a5b25'
            : '#b0845c';
    drawRoundedRect(ctx, -r * 0.78, -r * 0.58, r * 1.56, r * 1.16, r * 0.28);
    ctx.fill();
    ctx.stroke();
  } else if (
    itemId === 'wild_berries' ||
    itemId === 'wild_mushroom' ||
    itemId === 'wild_seeds' ||
    itemId === 'tree_resin' ||
    itemId === 'alchemical_reagent' ||
    itemId === 'river_pearl' ||
    itemId === 'seashell' ||
    itemId === 'coral_fragment'
  ) {
    ctx.fillStyle =
      itemId === 'wild_berries'
        ? '#be123c'
        : itemId === 'wild_mushroom'
          ? '#c2410c'
          : itemId === 'tree_resin'
            ? '#d97706'
            : itemId === 'alchemical_reagent'
              ? '#06b6d4'
              : itemId === 'river_pearl'
                ? '#f8fafc'
                : itemId === 'coral_fragment'
                  ? '#fb7185'
                  : '#d6c3a1';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (
    itemId === 'bird_feather' ||
    itemId === 'animal_bone' ||
    itemId === 'beast_fang' ||
    itemId === 'horn_antler' ||
    itemId === 'animal_tendon' ||
    itemId === 'creature_scale'
  ) {
    ctx.fillStyle =
      itemId === 'creature_scale'
        ? '#4d7c0f'
        : itemId === 'animal_tendon'
          ? '#d97706'
          : '#e5e7eb';
    ctx.beginPath();
    ctx.moveTo(-r * 0.65, r * 0.65);
    ctx.quadraticCurveTo(0, -r * 0.85, r * 0.65, -r * 0.65);
    ctx.quadraticCurveTo(r * 0.35, r * 0.45, -r * 0.65, r * 0.65);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = '#927b5e';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawHandSketchedItemIllustration(
  ctx: CanvasRenderingContext2D,
  itemId: string,
  cx: number,
  cy: number,
  size: number,
  mode: 'ink' | 'silhouette',
): void {
  ctx.save();
  ctx.translate(cx, cy);
  const s = size * 0.46;
  const isSil = mode === 'silhouette';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(3.5, size * 0.032);
  ctx.strokeStyle = isSil ? 'rgba(44, 28, 18, 0.68)' : '#180d06';
  if (isSil) {
    ctx.setLineDash([8, 6]);
  }
  const fillMetal = isSil ? 'rgba(64, 46, 32, 0.28)' : 'rgba(110, 126, 148, 0.58)';
  const fillWood = isSil ? 'rgba(64, 46, 32, 0.28)' : 'rgba(138, 86, 44, 0.58)';
  const fillArcane = isSil ? 'rgba(64, 46, 32, 0.28)' : 'rgba(28, 154, 214, 0.58)';
  const fillGold = isSil ? 'rgba(64, 46, 32, 0.28)' : 'rgba(217, 154, 38, 0.62)';
  const fillHerb = isSil ? 'rgba(64, 46, 32, 0.28)' : 'rgba(46, 139, 87, 0.58)';

  switch (itemId) {
    case 'copper_ingot':
    case 'bronze_ingot':
    case 'iron_ingot':
    case 'silver_ingot':
    case 'gold_ingot':
    case 'runesteel_ingot': {
      ctx.fillStyle =
        itemId === 'gold_ingot' || itemId === 'bronze_ingot' || itemId === 'copper_ingot'
          ? fillGold
          : itemId === 'runesteel_ingot'
            ? fillArcane
            : fillMetal;
      ctx.beginPath();
      ctx.moveTo(-s * 0.68, -s * 0.36);
      ctx.lineTo(s * 0.68, -s * 0.36);
      ctx.lineTo(s * 0.88, s * 0.38);
      ctx.lineTo(-s * 0.88, s * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.45, -s * 0.08);
      ctx.lineTo(s * 0.45, -s * 0.08);
      ctx.stroke();
      break;
    }
    case 'plant_cordage': {
      ctx.strokeStyle = isSil ? 'rgba(56, 40, 28, 0.55)' : '#785024';
      ctx.lineWidth = Math.max(6, size * 0.05);
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.34, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'tanned_leather': {
      ctx.fillStyle = fillWood;
      drawRoundedRect(ctx, -s * 0.72, -s * 0.55, s * 1.44, s * 1.1, s * 0.22);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'alchemical_reagent':
    case 'healing_draught':
    case 'herbal_salve': {
      ctx.fillStyle =
        itemId === 'healing_draught'
          ? isSil
            ? fillMetal
            : 'rgba(220, 68, 68, 0.55)'
          : itemId === 'herbal_salve'
            ? fillHerb
            : fillArcane;
      ctx.beginPath();
      ctx.arc(0, s * 0.24, s * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.18, -s * 0.78, s * 0.36, s * 0.48);
      ctx.strokeRect(-s * 0.18, -s * 0.78, s * 0.36, s * 0.48);
      break;
    }
    case 'arcane_shard': {
      ctx.fillStyle = fillArcane;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.88);
      ctx.lineTo(s * 0.48, -s * 0.08);
      ctx.lineTo(s * 0.28, s * 0.84);
      ctx.lineTo(-s * 0.28, s * 0.84);
      ctx.lineTo(-s * 0.48, -s * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'berry_ration':
    case 'cooked_meat':
    case 'roasted_fish': {
      ctx.fillStyle =
        itemId === 'cooked_meat'
          ? isSil
            ? fillWood
            : 'rgba(153, 27, 27, 0.58)'
          : itemId === 'roasted_fish'
            ? fillMetal
            : fillHerb;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.78, s * 0.46, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'runesteel_sword':
    case 'ironbrand_sword': {
      ctx.rotate(-0.42);
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.12);
      ctx.lineTo(s * 0.16, -s * 0.82);
      ctx.lineTo(s * 0.16, s * 0.38);
      ctx.lineTo(-s * 0.16, s * 0.38);
      ctx.lineTo(-s * 0.16, -s * 0.82);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.48, s * 0.38, s * 0.96, s * 0.14);
      ctx.strokeRect(-s * 0.48, s * 0.38, s * 0.96, s * 0.14);
      ctx.fillRect(-s * 0.1, s * 0.52, s * 0.2, s * 0.46);
      ctx.strokeRect(-s * 0.1, s * 0.52, s * 0.2, s * 0.46);
      if (!isSil && itemId === 'runesteel_sword') {
        ctx.strokeStyle = '#0284c7';
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.72);
        ctx.lineTo(0, s * 0.26);
        ctx.stroke();
      }
      break;
    }
    case 'oak_longbow':
    case 'ashwood_bow': {
      ctx.fillStyle = 'transparent';
      ctx.strokeStyle = isSil ? 'rgba(56, 40, 28, 0.55)' : '#5c381c';
      ctx.lineWidth = Math.max(5, size * 0.04);
      ctx.beginPath();
      ctx.moveTo(-s * 0.28, -s * 1.0);
      ctx.bezierCurveTo(s * 0.65, -s * 0.45, s * 0.65, s * 0.45, -s * 0.28, s * 1.0);
      ctx.stroke();
      ctx.lineWidth = Math.max(2, size * 0.016);
      ctx.strokeStyle = isSil ? 'rgba(56, 40, 28, 0.4)' : '#3d2817';
      ctx.beginPath();
      ctx.moveTo(-s * 0.28, -s * 1.0);
      ctx.lineTo(-s * 0.28, s * 1.0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.52, 0);
      ctx.lineTo(s * 0.78, 0);
      ctx.moveTo(s * 0.55, -s * 0.14);
      ctx.lineTo(s * 0.78, 0);
      ctx.lineTo(s * 0.55, s * 0.14);
      ctx.stroke();
      break;
    }
    case 'stone_pickaxe':
    case 'iron_pickaxe':
    case 'runesteel_pickaxe': {
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.09, -s * 0.68, s * 0.18, s * 1.65);
      ctx.strokeRect(-s * 0.09, -s * 0.68, s * 0.18, s * 1.65);
      ctx.fillStyle = itemId === 'runesteel_pickaxe' ? fillArcane : fillMetal;
      ctx.beginPath();
      ctx.moveTo(-s * 0.96, -s * 0.28);
      ctx.quadraticCurveTo(0, -s * 0.95, s * 0.96, -s * 0.28);
      ctx.quadraticCurveTo(0, -s * 0.58, -s * 0.96, -s * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'flint_hatchet':
    case 'woodcutter_axe': {
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.14, -s * 0.75, s * 0.2, s * 1.72);
      ctx.strokeRect(-s * 0.14, -s * 0.75, s * 0.2, s * 1.72);
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.moveTo(s * 0.06, -s * 0.62);
      ctx.lineTo(s * 0.85, -s * 0.82);
      ctx.quadraticCurveTo(s * 1.0, -s * 0.35, s * 0.76, s * 0.05);
      ctx.lineTo(s * 0.06, -s * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'foraging_knife': {
      ctx.rotate(-0.55);
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.9);
      ctx.quadraticCurveTo(s * 0.3, -s * 0.25, s * 0.16, s * 0.2);
      ctx.lineTo(-s * 0.16, s * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.12, s * 0.2, s * 0.24, s * 0.65);
      ctx.strokeRect(-s * 0.12, s * 0.2, s * 0.24, s * 0.65);
      break;
    }
    case 'camp_shovel':
    case 'reinforced_shovel': {
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.08, -s * 0.95, s * 0.16, s * 1.25);
      ctx.strokeRect(-s * 0.08, -s * 0.95, s * 0.16, s * 1.25);
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, s * 0.25);
      ctx.lineTo(s * 0.42, s * 0.25);
      ctx.lineTo(s * 0.36, s * 0.72);
      ctx.lineTo(0, s * 1.02);
      ctx.lineTo(-s * 0.36, s * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'terrain_leveler': {
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.08, -s * 0.92, s * 0.16, s * 1.35);
      ctx.strokeRect(-s * 0.08, -s * 0.92, s * 0.16, s * 1.35);
      ctx.fillStyle = fillMetal;
      ctx.fillRect(-s * 0.72, s * 0.42, s * 1.44, s * 0.38);
      ctx.strokeRect(-s * 0.72, s * 0.42, s * 1.44, s * 0.38);
      break;
    }
    case 'iron_helm': {
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.arc(0, -s * 0.08, s * 0.72, Math.PI, 0);
      ctx.lineTo(s * 0.72, s * 0.65);
      ctx.lineTo(s * 0.2, s * 0.65);
      ctx.lineTo(s * 0.2, s * 0.18);
      ctx.lineTo(-s * 0.2, s * 0.18);
      ctx.lineTo(-s * 0.2, s * 0.65);
      ctx.lineTo(-s * 0.72, s * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'vanguard_chestplate': {
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.moveTo(-s * 0.62, -s * 0.85);
      ctx.lineTo(-s * 0.28, -s * 0.85);
      ctx.quadraticCurveTo(0, -s * 0.5, s * 0.28, -s * 0.85);
      ctx.lineTo(s * 0.62, -s * 0.85);
      ctx.lineTo(s * 0.82, -s * 0.28);
      ctx.lineTo(s * 0.56, s * 0.82);
      ctx.lineTo(-s * 0.56, s * 0.82);
      ctx.lineTo(-s * 0.82, -s * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fillArcane;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.35);
      ctx.lineTo(s * 0.2, 0);
      ctx.lineTo(0, s * 0.35);
      ctx.lineTo(-s * 0.2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'vanguard_buckler': {
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.82, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = fillWood;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'leather_gloves': {
      ctx.fillStyle = fillWood;
      drawRoundedRect(ctx, -s * 0.45, -s * 0.35, s * 0.88, s * 1.1, s * 0.2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.45, s * 0.15);
      ctx.lineTo(s * 0.43, s * 0.15);
      ctx.stroke();
      break;
    }
    case 'iron_greaves': {
      ctx.fillStyle = fillMetal;
      ctx.fillRect(-s * 0.58, -s * 0.72, s * 0.42, s * 1.48);
      ctx.strokeRect(-s * 0.58, -s * 0.72, s * 0.42, s * 1.48);
      ctx.fillRect(s * 0.16, -s * 0.72, s * 0.42, s * 1.48);
      ctx.strokeRect(s * 0.16, -s * 0.72, s * 0.42, s * 1.48);
      break;
    }
    case 'scout_boots': {
      ctx.fillStyle = fillWood;
      ctx.beginPath();
      ctx.moveTo(-s * 0.52, -s * 0.65);
      ctx.lineTo(-s * 0.08, -s * 0.65);
      ctx.lineTo(-s * 0.08, s * 0.35);
      ctx.lineTo(s * 0.58, s * 0.35);
      ctx.lineTo(s * 0.58, s * 0.72);
      ctx.lineTo(-s * 0.52, s * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'hunter_quiver': {
      ctx.fillStyle = fillWood;
      ctx.beginPath();
      ctx.moveTo(-s * 0.38, -s * 0.65);
      ctx.lineTo(s * 0.38, -s * 0.65);
      ctx.lineTo(s * 0.22, s * 0.85);
      ctx.lineTo(-s * 0.22, s * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, -s * 0.92);
      ctx.lineTo(-s * 0.1, -s * 0.65);
      ctx.moveTo(s * 0.15, -s * 0.94);
      ctx.lineTo(s * 0.08, -s * 0.65);
      ctx.stroke();
      break;
    }
    case 'bronze_signet': {
      ctx.strokeStyle = isSil ? 'rgba(44, 28, 18, 0.68)' : '#b45309';
      ctx.lineWidth = Math.max(8, size * 0.065);
      ctx.beginPath();
      ctx.arc(0, s * 0.08, s * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = fillGold;
      ctx.fillRect(-s * 0.22, -s * 0.7, s * 0.44, s * 0.32);
      ctx.strokeRect(-s * 0.22, -s * 0.7, s * 0.44, s * 0.32);
      break;
    }
    case 'sky_amulet': {
      ctx.strokeStyle = isSil ? 'rgba(44, 28, 18, 0.68)' : '#d97706';
      ctx.beginPath();
      ctx.arc(0, -s * 0.2, s * 0.58, Math.PI * 0.9, Math.PI * 2.1);
      ctx.stroke();
      ctx.fillStyle = fillArcane;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.25);
      ctx.lineTo(s * 0.45, s * 0.25);
      ctx.lineTo(0, s * 0.82);
      ctx.lineTo(-s * 0.45, s * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'hunting_arrows': {
      for (const ox of [-s * 0.28, 0, s * 0.28]) {
        ctx.beginPath();
        ctx.moveTo(ox, s * 0.75);
        ctx.lineTo(ox, -s * 0.78);
        ctx.moveTo(ox - s * 0.11, -s * 0.55);
        ctx.lineTo(ox, -s * 0.82);
        ctx.lineTo(ox + s * 0.11, -s * 0.55);
        ctx.stroke();
      }
      break;
    }
    case 'blasting_charge': {
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.arc(0, s * 0.18, s * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.44);
      ctx.quadraticCurveTo(s * 0.35, -s * 0.85, s * 0.58, -s * 0.72);
      ctx.stroke();
      break;
    }
    default: {
      ctx.fillStyle = fillMetal;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
  }

  if (isSil) {
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(42, 24, 14, 0.72)';
    ctx.font = `bold ${Math.round(size * 0.28)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 0);
  }
  ctx.restore();
}

function fitSingleLineFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxFontPx: number,
  minFontPx: number,
  weight: string,
  family: string,
): number {
  let px = maxFontPx;
  while (px > minFontPx) {
    ctx.font = `${weight} ${px}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return px;
    px -= 2;
  }
  return minFontPx;
}

export function paintBookLeftPageCanvas(
  surface: BookSurfaceHandle,
  station: CraftingStationDefinition,
  entry: StationRecipeBookEntry | null,
  pageIndex: number,
  totalPages: number,
  isSelectedGuide: boolean,
  infiniteResources: boolean,
): void {
  const ingSig = entry
    ? entry.ingredients.map((i) => `${i.itemId}:${i.available}/${i.required}`).join(',')
    : 'empty';
  const key = `L2:${station.type}:${pageIndex}/${totalPages}:${entry?.recipeId ?? 'none'}:${entry?.discovered ? 1 : 0}:${isSelectedGuide ? 1 : 0}:${infiniteResources ? 1 : 0}:${ingSig}`;
  if (surface.lastRenderKey === key || !surface.ctx) return;
  surface.lastRenderKey = key;

  const ctx = surface.ctx;
  const W = surface.width;
  const H = surface.height;
  paintParchmentBase(ctx, W, H, 'left', station.bookTheme.accentColorHex);

  const leftPad = 96;
  const rightPad = 1418;
  const contentW = rightPad - leftPad;

  // 1. Top Header Row
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2d190b';
  ctx.font = `700 35px ${UI_FONT}`;
  ctx.fillText(
    `${entry ? entry.categoryLabel.toUpperCase() : 'TRATADO'}  •  PÁG. ${pageIndex + 1}/${Math.max(1, totalPages)}`,
    leftPad,
    120,
  );

  // Guide Seal Button on top-right
  if (entry?.discovered) {
    drawRoundedRect(ctx, rightPad - 374, 84, 374, 72, 14);
    ctx.fillStyle = isSelectedGuide ? '#14532d' : '#fbf3df';
    ctx.fill();
    ctx.strokeStyle = isSelectedGuide ? '#0b3b20' : '#241409';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = isSelectedGuide ? '#ffffff' : '#110904';
    ctx.font = `700 33px ${UI_FONT}`;
    ctx.fillText(isSelectedGuide ? '✓ GUIA FIXADO' : '[F] FIXAR GUIA', rightPad - 187, 121);
  }

  // 2. Large Clear Recipe Title
  const title = entry
    ? entry.discovered
      ? `${entry.outputName}${entry.outputQuantity > 1 ? ` ×${entry.outputQuantity}` : ''}`
      : 'Receita Não Descoberta'
    : 'Nenhuma Receita';
  const titlePx = fitSingleLineFont(ctx, title, contentW, 64, 48, '700', DISPLAY_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#110804';
  ctx.font = `700 ${titlePx}px ${DISPLAY_FONT}`;
  ctx.fillText(title, leftPad, 232);

  // 3. Compact Hand-Drawn Sketch + Tool/Action Card Side-by-Side
  const row3Y = 298;
  const row3H = 296;
  const sketchW = 356;

  drawRoundedRect(ctx, leftPad, row3Y, sketchW, row3H, 16);
  ctx.fillStyle = 'rgba(218, 198, 158, 0.45)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.78)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Drafting crosshairs inside sketch frame
  ctx.strokeStyle = 'rgba(64, 38, 20, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(leftPad + sketchW * 0.5, row3Y + 18);
  ctx.lineTo(leftPad + sketchW * 0.5, row3Y + row3H - 18);
  ctx.moveTo(leftPad + 18, row3Y + row3H * 0.5);
  ctx.lineTo(leftPad + sketchW - 18, row3Y + row3H * 0.5);
  ctx.stroke();

  if (entry) {
    drawHandSketchedItemIllustration(
      ctx,
      entry.outputSilhouetteItemId,
      leftPad + sketchW * 0.5,
      row3Y + row3H * 0.5,
      240,
      entry.discovered ? 'ink' : 'silhouette',
    );
  }

  // Tool & Action Card next to sketch
  const toolX = leftPad + sketchW + 28;
  const toolW = rightPad - toolX;
  drawRoundedRect(ctx, toolX, row3Y, toolW, row3H, 16);
  ctx.fillStyle = 'rgba(255, 250, 238, 0.80)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.74)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#5c3317';
  ctx.font = `700 32px ${UI_FONT}`;
  ctx.fillText('FERRAMENTA E AÇÃO', toolX + 28, row3Y + 46);

  if (!entry || !entry.discovered) {
    ctx.fillStyle = '#2d1a0d';
    ctx.font = `600 38px ${UI_FONT}`;
    ctx.fillText('Desconhecida', toolX + 28, row3Y + 132);
  } else {
    ctx.fillStyle = '#110804';
    ctx.font = `700 42px ${UI_FONT}`;
    drawWrappedText(ctx, entry.requiredToolLabel, toolX + 28, row3Y + 114, toolW - 56, 50, 2);

    // Distinct action badge
    drawRoundedRect(ctx, toolX + 28, row3Y + 214, Math.min(toolW - 56, 460), 60, 12);
    ctx.fillStyle = '#e7d2a7';
    ctx.fill();
    ctx.strokeStyle = '#3b2211';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#110804';
    ctx.font = `700 34px ${UI_FONT}`;
    ctx.fillText(`Ação: ${entry.operationLabel}`, toolX + 48, row3Y + 245);
  }

  // 4. Divider & Materials Header
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.56)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(leftPad, 632);
  ctx.lineTo(rightPad, 632);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#241309';
  ctx.font = `700 38px ${UI_FONT}`;
  ctx.fillText('MATERIAIS NECESSÁRIOS', leftPad, 686);

  // 5. Spacious High-Contrast Ingredient Cards
  if (!entry || !entry.discovered) {
    drawRoundedRect(ctx, leftPad, 742, contentW, 380, 18);
    ctx.fillStyle = 'rgba(255, 250, 238, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(54, 32, 16, 0.55)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.fillStyle = '#241309';
    ctx.font = `600 40px ${UI_FONT}`;
    drawWrappedText(
      ctx,
      entry?.discoveryHint ??
        'Explore a fronteira e colete novos materiais para desvendar esta fórmula.',
      leftPad + 36,
      820,
      contentW - 72,
      54,
      4,
    );
  } else {
    let cardY = 740;
    const cardH = 224;
    const cardGap = 24;
    const badgeW = 256;
    const maxNameW = contentW - 210 - badgeW - 44;

    for (let i = 0; i < Math.min(4, entry.ingredients.length); i++) {
      const ing = entry.ingredients[i];
      const cy = cardY + cardH * 0.5;

      drawRoundedRect(ctx, leftPad, cardY, contentW, cardH, 18);
      ctx.fillStyle = 'rgba(255, 251, 242, 0.86)';
      ctx.fill();
      ctx.strokeStyle = ing.satisfied ? '#166534' : 'rgba(42, 24, 12, 0.72)';
      ctx.lineWidth = 4;
      ctx.stroke();

      drawHandSketchedMaterialIcon(ctx, ing.itemId, leftPad + 76, cy, 112);

      const namePx = fitSingleLineFont(ctx, ing.itemName, maxNameW, 48, 36, '700', UI_FONT);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#110804';
      ctx.font = `700 ${namePx}px ${UI_FONT}`;
      ctx.fillText(ing.itemName, leftPad + 152, cy);

      const badgeX = rightPad - badgeW - 24;
      const badgeY = cy - 52;
      drawRoundedRect(ctx, badgeX, badgeY, badgeW, 104, 14);
      ctx.fillStyle = ing.satisfied ? '#14532d' : '#991b1b';
      ctx.fill();
      ctx.strokeStyle = ing.satisfied ? '#0b3b20' : '#6f1111';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 44px ${UI_FONT}`;
      const qtyLabel = infiniteResources
        ? `×${ing.required}  (∞)`
        : `${ing.available} / ${ing.required}${ing.satisfied ? ' ✓' : ''}`;
      ctx.fillText(qtyLabel, badgeX + badgeW * 0.5, cy + 2);

      cardY += cardH + cardGap;
    }
  }

  // 6. Bottom Left Navigation Cue
  const hasPrev = pageIndex > 0;
  drawRoundedRect(ctx, leftPad, 1838, 392, 86, 14);
  ctx.fillStyle = hasPrev ? '#fbf3df' : 'rgba(235, 222, 194, 0.45)';
  ctx.fill();
  ctx.strokeStyle = hasPrev ? '#241409' : 'rgba(68, 42, 22, 0.35)';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.fillStyle = hasPrev ? '#110804' : 'rgba(68, 42, 22, 0.50)';
  ctx.font = `700 38px ${UI_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('◂ Anterior [A]', leftPad + 196, 1882);

  markBookSurfaceUpdated(surface);
}

export function paintBookRightPageCanvas(
  surface: BookSurfaceHandle,
  station: CraftingStationDefinition,
  entry: StationRecipeBookEntry | null,
  pageIndex: number,
  totalPages: number,
): void {
  const key = `R2:${station.type}:${pageIndex}/${totalPages}:${entry?.recipeId ?? 'none'}:${entry?.discovered ? 1 : 0}`;
  if (surface.lastRenderKey === key || !surface.ctx) return;
  surface.lastRenderKey = key;

  const ctx = surface.ctx;
  const W = surface.width;
  const H = surface.height;
  paintParchmentBase(ctx, W, H, 'right', station.bookTheme.accentColorHex);

  const leftPad = 118;
  const rightPad = 1440;
  const contentW = rightPad - leftPad;

  const cols = Math.max(1, Math.min(3, station.gridCols));
  const rows = Math.max(1, Math.min(3, station.gridRows));

  // 1. Top Header + Close Button
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2d190b';
  ctx.font = `700 35px ${UI_FONT}`;
  ctx.fillText(`${station.shortName.toUpperCase()}  •  GRADE ${cols}×${rows}`, leftPad, 120);

  drawRoundedRect(ctx, rightPad - 348, 84, 348, 72, 14);
  ctx.fillStyle = 'rgba(153, 27, 27, 0.14)';
  ctx.fill();
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7f1d1d';
  ctx.font = `700 33px ${UI_FONT}`;
  ctx.fillText('[L] FECHAR ✕', rightPad - 174, 121);

  // 2. Large Crisp Dynamic Station Grid (2×2, 3×2, or 3×3)
  const cellSize = rows <= 2 ? 238 : 224;
  const gap = 18;
  const gridTotalW = cellSize * cols + gap * (cols - 1);
  const gridTotalH = cellSize * rows + gap * (rows - 1);
  const gridStartX = Math.round(leftPad + (contentW - gridTotalW) * 0.5);
  const gridStartY = Math.round(208 + (708 - gridTotalH) * 0.5);

  drawRoundedRect(ctx, gridStartX - 28, gridStartY - 26, gridTotalW + 56, gridTotalH + 52, 20);
  ctx.fillStyle = 'rgba(202, 174, 122, 0.34)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(34, 18, 8, 0.80)';
  ctx.lineWidth = 5;
  ctx.stroke();

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const slotIdx = r * 3 + c;
      const cx = gridStartX + c * (cellSize + gap);
      const cy = gridStartY + r * (cellSize + gap);
      const cell = entry?.pattern3x3[slotIdx];
      const hasItem = Boolean(entry?.discovered && cell?.itemId);

      drawRoundedRect(ctx, cx, cy, cellSize, cellSize, 14);
      ctx.fillStyle = hasItem ? '#fcf5e3' : 'rgba(218, 196, 152, 0.55)';
      ctx.fill();
      ctx.strokeStyle = hasItem ? '#1e1007' : 'rgba(56, 34, 18, 0.50)';
      ctx.lineWidth = hasItem ? 5 : 3;
      ctx.stroke();

      if (entry && !entry.discovered) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(54, 32, 16, 0.50)';
        ctx.font = `700 54px ${UI_FONT}`;
        ctx.fillText('?', cx + cellSize * 0.5, cy + cellSize * 0.5);
      } else if (hasItem && cell?.itemId) {
        drawHandSketchedMaterialIcon(ctx, cell.itemId, cx + cellSize * 0.5, cy + 84, 118);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#110804';
        ctx.font = `700 38px ${UI_FONT}`;
        ctx.fillText(shortMaterialLabel(cell.itemId), cx + cellSize * 0.5, cy + cellSize - 38);
      }
    }
  }

  // 3. Divider & Crafting Steps Section
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.56)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(leftPad, 968);
  ctx.lineTo(rightPad, 968);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#241309';
  ctx.font = `700 38px ${UI_FONT}`;
  ctx.fillText('ETAPAS DE FABRICAÇÃO', leftPad, 1020);

  if (!entry || !entry.discovered) {
    drawRoundedRect(ctx, leftPad, 1072, contentW, 300, 18);
    ctx.fillStyle = 'rgba(255, 250, 238, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(54, 32, 16, 0.55)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.fillStyle = '#241309';
    ctx.font = `600 40px ${UI_FONT}`;
    drawWrappedText(
      ctx,
      'Etapas ocultas. Desbloqueie esta receita obtendo seus reagentes no mundo.',
      leftPad + 36,
      1154,
      contentW - 72,
      54,
      3,
    );
  } else {
    let cardY = 1072;
    const cardH = 222;
    const cardGap = 22;
    for (let i = 0; i < Math.min(3, entry.craftingSteps.length); i++) {
      const step = entry.craftingSteps[i];

      drawRoundedRect(ctx, leftPad, cardY, contentW, cardH, 18);
      ctx.fillStyle = 'rgba(255, 251, 242, 0.84)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(42, 24, 12, 0.65)';
      ctx.lineWidth = 4;
      ctx.stroke();

      const badgeCx = leftPad + 64;
      const badgeCy = cardY + cardH * 0.5;
      ctx.beginPath();
      ctx.arc(badgeCx, badgeCy, 38, 0, Math.PI * 2);
      ctx.fillStyle = '#1e1007';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#faf0d7';
      ctx.font = `700 40px ${UI_FONT}`;
      ctx.fillText(String(step.stepNumber), badgeCx, badgeCy + 2);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#110804';
      ctx.font = `700 40px ${UI_FONT}`;
      ctx.fillText(step.label.toUpperCase(), leftPad + 128, cardY + 54);

      ctx.fillStyle = '#1e1108';
      ctx.font = `600 37px ${UI_FONT}`;
      drawWrappedText(
        ctx,
        step.description,
        leftPad + 128,
        cardY + 114,
        contentW - 158,
        48,
        2,
      );

      cardY += cardH + cardGap;
    }
  }

  // 4. Bottom Right Navigation Cue
  const hasNext = pageIndex + 1 < totalPages;
  drawRoundedRect(ctx, rightPad - 392, 1838, 392, 86, 14);
  ctx.fillStyle = hasNext ? '#fbf3df' : 'rgba(235, 222, 194, 0.45)';
  ctx.fill();
  ctx.strokeStyle = hasNext ? '#241409' : 'rgba(68, 42, 22, 0.35)';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = hasNext ? '#110804' : 'rgba(68, 42, 22, 0.50)';
  ctx.font = `700 38px ${UI_FONT}`;
  ctx.fillText('Próxima [D] ▸', rightPad - 196, 1882);

  markBookSurfaceUpdated(surface);
}
