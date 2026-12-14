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
  size: number;
  lastRenderKey: string;
  dispose: () => void;
}

function createNodeFallbackTexture(): THREE.DataTexture {
  const data = new Uint8Array([
    212, 188, 144, 255,
    202, 178, 134, 255,
    202, 178, 134, 255,
    212, 188, 144, 255,
  ]);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createReusableBookSurface(size = 1024): BookSurfaceHandle {
  if (typeof document === 'undefined') {
    const tex = createNodeFallbackTexture();
    return {
      texture: tex,
      canvas: null,
      ctx: null,
      size: 2,
      lastRenderKey: '',
      dispose: () => tex.dispose(),
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const tex = createNodeFallbackTexture();
    return {
      texture: tex,
      canvas: null,
      ctx: null,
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
  texture.anisotropy = 8;

  return {
    texture,
    canvas,
    ctx,
    size,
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
  const S = surface.size;
  const theme = station.bookTheme;

  const grad = ctx.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, hexToCss(shadeHex(theme.coverColorHex, 1.08)));
  grad.addColorStop(0.55, hexToCss(theme.coverColorHex));
  grad.addColorStop(1, hexToCss(shadeHex(theme.coverColorHex, 0.72)));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Subtle leather grain speckles
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  for (let i = 0; i < 420; i++) {
    const gx = ((i * 73 + 17) % 97) * (S / 97);
    const gy = ((i * 137 + 53) % 89) * (S / 89);
    ctx.fillRect(gx, gy, 4, 2);
  }

  // Spine crease strip on left side
  ctx.fillStyle = hexToCss(theme.spineColorHex, 0.9);
  ctx.fillRect(0, 0, S * 0.11, S);
  ctx.strokeStyle = hexToCss(theme.accentColorHex, 0.7);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(S * 0.11, 0);
  ctx.lineTo(S * 0.11, S);
  ctx.stroke();

  // Embossed double metallic frame
  const pad = S * 0.075;
  ctx.strokeStyle = hexToCss(theme.accentColorHex, 0.92);
  ctx.lineWidth = S * 0.012;
  drawRoundedRect(ctx, S * 0.14, pad, S * 0.80, S - pad * 2, S * 0.03);
  ctx.stroke();

  ctx.strokeStyle = hexToCss(theme.accentColorHex, 0.55);
  ctx.lineWidth = S * 0.005;
  drawRoundedRect(ctx, S * 0.165, pad + S * 0.025, S * 0.75, S - pad * 2 - S * 0.05, S * 0.02);
  ctx.stroke();

  // Center emblem
  drawStationEmblem(
    ctx,
    theme.emblemKind,
    S * 0.54,
    S * 0.43,
    S * 0.17,
    hexToCss(theme.accentColorHex),
    hexToCss(shadeHex(theme.coverColorHex, 0.65), 0.75),
  );

  // Title plaque
  ctx.fillStyle = 'rgba(20, 12, 8, 0.52)';
  drawRoundedRect(ctx, S * 0.19, S * 0.66, S * 0.70, S * 0.21, 14);
  ctx.fill();
  ctx.strokeStyle = hexToCss(theme.accentColorHex, 0.8);
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#efe0be';
  ctx.font = `bold ${Math.round(S * 0.048)}px Georgia, "Times New Roman", serif`;
  ctx.fillText(station.shortName.toUpperCase(), S * 0.54, S * 0.735);

  ctx.fillStyle = hexToCss(theme.accentColorHex);
  ctx.font = `italic ${Math.round(S * 0.029)}px Georgia, serif`;
  ctx.fillText(theme.subtitle, S * 0.54, S * 0.81);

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
  const S = surface.size;
  const bg = ctx.createLinearGradient(0, 0, S, 0);
  bg.addColorStop(0, '#ab8f5f');
  bg.addColorStop(0.14, '#d1ba8e');
  bg.addColorStop(0.86, '#ceb78b');
  bg.addColorStop(1, '#af9362');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  ctx.strokeStyle = 'rgba(56, 34, 18, 0.36)';
  ctx.lineWidth = 3;
  ctx.strokeRect(S * 0.06, S * 0.06, S * 0.88, S * 0.88);

  // Faint hand-inked parchment lines so turning leaf feels authentic
  ctx.strokeStyle = 'rgba(46, 28, 15, 0.34)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 8; i++) {
    const yy = S * (0.16 + i * 0.09);
    ctx.beginPath();
    ctx.moveTo(S * 0.14, yy);
    ctx.lineTo(S * (0.72 + ((i * 19) % 14) * 0.01), yy);
    ctx.stroke();
  }
  markBookSurfaceUpdated(surface);
}

function paintParchmentBase(
  ctx: CanvasRenderingContext2D,
  S: number,
  side: 'left' | 'right',
  accentHex: number,
): void {
  const grad = ctx.createLinearGradient(0, 0, S, 0);
  if (side === 'left') {
    grad.addColorStop(0, '#ae9262');
    grad.addColorStop(0.08, '#d0b98c');
    grad.addColorStop(0.85, '#d6c094');
    grad.addColorStop(1, '#9b7e50'); // Spine shadow
  } else {
    grad.addColorStop(0, '#9b7e50'); // Spine shadow
    grad.addColorStop(0.14, '#d6c094');
    grad.addColorStop(0.92, '#d0b98c');
    grad.addColorStop(1, '#ae9262');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Subtle parchment blotches
  ctx.fillStyle = 'rgba(116, 78, 38, 0.09)';
  ctx.beginPath();
  ctx.arc(S * 0.24, S * 0.18, S * 0.15, 0, Math.PI * 2);
  ctx.arc(S * 0.78, S * 0.82, S * 0.18, 0, Math.PI * 2);
  ctx.fill();

  // Hand-inked parchment margin frame
  const m = S * 0.048;
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.78)';
  ctx.lineWidth = 4.5;
  ctx.strokeRect(m, m, S - m * 2, S - m * 2);

  ctx.strokeStyle = hexToCss(accentHex, 0.58);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(m + 10, m + 10, S - (m + 10) * 2, S - (m + 10) * 2);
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

  if (itemId === 'wood_timber') {
    ctx.fillStyle = '#8f5d32';
    drawRoundedRect(ctx, -r * 0.95, -r * 0.45, r * 1.9, r * 0.9, r * 0.18);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.12);
    ctx.lineTo(r * 0.65, -r * 0.12);
    ctx.moveTo(-r * 0.45, r * 0.16);
    ctx.lineTo(r * 0.48, r * 0.16);
    ctx.stroke();
  } else if (itemId === 'raw_iron') {
    ctx.fillStyle = '#7a8a9e';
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
  } else if (itemId === 'forged_stone') {
    ctx.fillStyle = '#666d78';
    drawRoundedRect(ctx, -r * 0.82, -r * 0.65, r * 1.64, r * 1.3, r * 0.18);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.65, 0);
    ctx.lineTo(r * 0.65, 0);
    ctx.moveTo(0, -r * 0.65);
    ctx.lineTo(0, 0);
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
  } else if (itemId === 'arcane_shard') {
    ctx.fillStyle = '#249fd8';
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

  switch (itemId) {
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
      // Crossguard + grip
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.48, s * 0.38, s * 0.96, s * 0.14);
      ctx.strokeRect(-s * 0.48, s * 0.38, s * 0.96, s * 0.14);
      ctx.fillRect(-s * 0.1, s * 0.52, s * 0.2, s * 0.46);
      ctx.strokeRect(-s * 0.1, s * 0.52, s * 0.2, s * 0.46);
      if (!isSil) {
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
      // Nocked arrow sketch
      ctx.beginPath();
      ctx.moveTo(-s * 0.52, 0);
      ctx.lineTo(s * 0.78, 0);
      ctx.moveTo(s * 0.55, -s * 0.14);
      ctx.lineTo(s * 0.78, 0);
      ctx.lineTo(s * 0.55, s * 0.14);
      ctx.stroke();
      break;
    }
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
    case 'healing_draught': {
      ctx.fillStyle = isSil ? fillMetal : 'rgba(220, 68, 68, 0.55)';
      ctx.beginPath();
      ctx.arc(0, s * 0.25, s * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fillWood;
      ctx.fillRect(-s * 0.18, -s * 0.78, s * 0.36, s * 0.48);
      ctx.strokeRect(-s * 0.18, -s * 0.78, s * 0.36, s * 0.48);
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
  const key = `L:${station.type}:${pageIndex}/${totalPages}:${entry?.recipeId ?? 'none'}:${entry?.discovered ? 1 : 0}:${isSelectedGuide ? 1 : 0}:${infiniteResources ? 1 : 0}:${ingSig}`;
  if (surface.lastRenderKey === key || !surface.ctx) return;
  surface.lastRenderKey = key;

  const ctx = surface.ctx;
  const S = surface.size;
  paintParchmentBase(ctx, S, 'left', station.bookTheme.accentColorHex);

  const leftPad = 76;
  const rightPad = 932;

  // Top Header Row
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3b2211';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText(
    `${entry ? entry.categoryLabel.toUpperCase() : 'TRATADO'}  •  PÁG. ${pageIndex + 1}/${Math.max(1, totalPages)}`,
    leftPad,
    92,
  );

  // Guide Seal Pill on top-right of left page
  if (entry?.discovered) {
    ctx.fillStyle = isSelectedGuide ? '#1b4332' : 'rgba(72, 44, 22, 0.18)';
    drawRoundedRect(ctx, 680, 68, 250, 46, 10);
    ctx.fill();
    ctx.strokeStyle = isSelectedGuide ? '#2d6a4f' : '#3b2211';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = isSelectedGuide ? '#e6f5ed' : '#1f1108';
    ctx.font = 'bold 22px Georgia, serif';
    ctx.fillText(isSelectedGuide ? '✓ GUIA FIXADO' : '[F] FIXAR GUIA', 805, 92);
  }

  // Recipe Title
  ctx.textAlign = 'left';
  ctx.fillStyle = '#160b05';
  ctx.font = 'bold 40px Georgia, serif';
  const title = entry
    ? entry.discovered
      ? `${entry.outputName}${entry.outputQuantity > 1 ? ` ×${entry.outputQuantity}` : ''}`
      : 'Receita Não Descoberta'
    : 'Nenhuma Receita';
  drawWrappedText(ctx, title, leftPad, 148, rightPad - leftPad, 44, 2);

  // Hand-drawn illustration parchment inset
  drawRoundedRect(ctx, leftPad, 208, 856, 265, 14);
  ctx.fillStyle = 'rgba(186, 155, 102, 0.44)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(48, 28, 14, 0.74)';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Drafting crosshairs inside sketch frame
  ctx.strokeStyle = 'rgba(74, 46, 24, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(504, 222);
  ctx.lineTo(504, 458);
  ctx.moveTo(110, 340);
  ctx.lineTo(898, 340);
  ctx.stroke();

  if (entry) {
    drawHandSketchedItemIllustration(
      ctx,
      entry.outputSilhouetteItemId,
      504,
      340,
      235,
      entry.discovered ? 'ink' : 'silhouette',
    );
  }

  // Divider
  ctx.strokeStyle = 'rgba(48, 28, 14, 0.62)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(leftPad, 496);
  ctx.lineTo(rightPad, 496);
  ctx.stroke();

  // Materials Section
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2b180b';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText('MATERIAIS NECESSÁRIOS', leftPad, 530);

  if (!entry || !entry.discovered) {
    ctx.fillStyle = '#3f2614';
    ctx.font = 'italic 26px Georgia, serif';
    drawWrappedText(
      ctx,
      entry?.discoveryHint ?? 'Explore a fronteira e colete novos materiais para desvendar esta fórmula.',
      leftPad,
      588,
      rightPad - leftPad,
      36,
      4,
    );
  } else {
    let rowY = 582;
    for (let i = 0; i < Math.min(4, entry.ingredients.length); i++) {
      const ing = entry.ingredients[i];
      drawHandSketchedMaterialIcon(ctx, ing.itemId, leftPad + 28, rowY, 48);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#160b05';
      ctx.font = 'bold 26px Georgia, serif';
      ctx.fillText(ing.itemName, leftPad + 68, rowY);

      ctx.textAlign = 'right';
      ctx.fillStyle = ing.satisfied ? '#14532d' : '#7f1d1d';
      ctx.font = 'bold 27px Georgia, serif';
      const qtyLabel = infiniteResources
        ? `×${ing.required}  (∞)`
        : `${ing.available} / ${ing.required} ${ing.satisfied ? '✓' : ''}`;
      ctx.fillText(qtyLabel, rightPad, rowY);
      rowY += 56;
    }

    // Tool Box
    drawRoundedRect(ctx, leftPad, 808, rightPad - leftPad, 74, 10);
    ctx.fillStyle = 'rgba(72, 44, 22, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(54, 32, 16, 0.56)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#3b2211';
    ctx.font = 'bold 21px Georgia, serif';
    ctx.fillText('FERRAMENTA & AÇÃO', leftPad + 18, 830);

    ctx.fillStyle = '#160b05';
    ctx.font = 'bold 25px Georgia, serif';
    ctx.fillText(`${entry.requiredToolLabel}  (${entry.operationLabel})`, leftPad + 18, 862);
  }

  // Bottom Left Margin Navigation Cue
  ctx.fillStyle = pageIndex > 0 ? '#1f1108' : 'rgba(68, 42, 22, 0.48)';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText('◂ Anterior [A]', leftPad, 938);

  markBookSurfaceUpdated(surface);
}

export function paintBookRightPageCanvas(
  surface: BookSurfaceHandle,
  station: CraftingStationDefinition,
  entry: StationRecipeBookEntry | null,
  pageIndex: number,
  totalPages: number,
): void {
  const key = `R:${station.type}:${pageIndex}/${totalPages}:${entry?.recipeId ?? 'none'}:${entry?.discovered ? 1 : 0}`;
  if (surface.lastRenderKey === key || !surface.ctx) return;
  surface.lastRenderKey = key;

  const ctx = surface.ctx;
  const S = surface.size;
  paintParchmentBase(ctx, S, 'right', station.bookTheme.accentColorHex);

  const leftPad = 88;
  const rightPad = 944;

  // Header + Close tab
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3b2211';
  ctx.font = 'bold 25px Georgia, serif';
  ctx.fillText(`${station.shortName.toUpperCase()}  •  GRADE 3×3`, leftPad, 92);

  drawRoundedRect(ctx, 766, 68, 178, 44, 10);
  ctx.fillStyle = 'rgba(139, 30, 30, 0.18)';
  ctx.fill();
  ctx.strokeStyle = '#6f1717';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#6f1717';
  ctx.font = 'bold 22px Georgia, serif';
  ctx.fillText('[L] FECHAR ✕', 855, 91);

  // 3x3 Technical Grid Drawing
  const cellSize = 132;
  const gap = 14;
  const gridTotal = cellSize * 3 + gap * 2;
  const gridStartX = Math.round((S - gridTotal) * 0.5) + 8;
  const gridStartY = 138;

  // Outer drafting border around 3x3 grid
  drawRoundedRect(ctx, gridStartX - 20, gridStartY - 18, gridTotal + 40, gridTotal + 36, 14);
  ctx.fillStyle = 'rgba(166, 134, 82, 0.36)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.78)';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  for (let i = 0; i < 9; i++) {
    const r = Math.floor(i / 3);
    const c = i % 3;
    const cx = gridStartX + c * (cellSize + gap);
    const cy = gridStartY + r * (cellSize + gap);
    const cell = entry?.pattern3x3[i];
    const hasItem = Boolean(entry?.discovered && cell?.itemId);

    drawRoundedRect(ctx, cx, cy, cellSize, cellSize, 10);
    ctx.fillStyle = hasItem ? 'rgba(225, 205, 165, 0.84)' : 'rgba(188, 160, 114, 0.48)';
    ctx.fill();
    ctx.strokeStyle = hasItem ? '#2a170b' : 'rgba(56, 34, 18, 0.48)';
    ctx.lineWidth = hasItem ? 4 : 2.2;
    ctx.stroke();

    if (entry && !entry.discovered) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(54, 32, 16, 0.46)';
      ctx.font = 'bold 34px Georgia, serif';
      ctx.fillText('?', cx + cellSize * 0.5, cy + cellSize * 0.5);
    } else if (hasItem && cell?.itemId) {
      drawHandSketchedMaterialIcon(ctx, cell.itemId, cx + cellSize * 0.5, cy + cellSize * 0.42, 74);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#180d06';
      ctx.font = 'bold 21px Georgia, serif';
      ctx.fillText(shortMaterialLabel(cell.itemId), cx + cellSize * 0.5, cy + cellSize - 22);
    }
  }

  // Crafting Steps Section
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2b180b';
  ctx.font = 'bold 25px Georgia, serif';
  ctx.fillText('ETAPAS DE FABRICAÇÃO', leftPad, 610);

  if (!entry || !entry.discovered) {
    ctx.fillStyle = '#3f2614';
    ctx.font = 'italic 25px Georgia, serif';
    drawWrappedText(
      ctx,
      'Etapas ocultas. Desbloqueie esta receita obtendo seus reagentes no mundo.',
      leftPad,
      664,
      rightPad - leftPad,
      36,
      3,
    );
  } else {
    let sy = 666;
    for (let i = 0; i < Math.min(3, entry.craftingSteps.length); i++) {
      const step = entry.craftingSteps[i];
      ctx.beginPath();
      ctx.arc(leftPad + 20, sy + 6, 18, 0, Math.PI * 2);
      ctx.fillStyle = '#29160b';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#efe0be';
      ctx.font = 'bold 21px Georgia, serif';
      ctx.fillText(String(step.stepNumber), leftPad + 20, sy + 7);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#160b05';
      ctx.font = 'bold 22px Georgia, serif';
      const lineText = `${step.label}: ${step.description}`;
      sy = drawWrappedText(ctx, lineText, leftPad + 52, sy + 6, rightPad - (leftPad + 52), 28, 2) + 16;
    }
  }

  // Bottom Right Margin Navigation Cue
  ctx.textAlign = 'right';
  ctx.fillStyle = pageIndex + 1 < totalPages ? '#1f1108' : 'rgba(68, 42, 22, 0.48)';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.fillText('Próxima [D] ▸', rightPad, 938);

  markBookSurfaceUpdated(surface);
}
