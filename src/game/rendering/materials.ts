import * as THREE from 'three';

export interface ProceduralTextureSet {
  groundAlbedo: THREE.CanvasTexture;
  groundBump: THREE.CanvasTexture;
  stoneAlbedo: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  metalBrushBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

// Deterministic pseudo-random helper so textures look crisp & consistent
function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Courtyard stone + moss albedo & bump
  const [gCanvas, gCtx] = makeCanvas(512);
  const [gbCanvas, gbCtx] = makeCanvas(512);

  gCtx.fillStyle = '#5c6652';
  gCtx.fillRect(0, 0, 512, 512);
  gbCtx.fillStyle = '#808080';
  gbCtx.fillRect(0, 0, 512, 512);

  const cell = 64;
  for (let row = 0; row < 8; row++) {
    const offset = (row % 2) * (cell * 0.5);
    for (let col = -1; col < 9; col++) {
      const r = hash2d(col + 13, row + 7);
      const x = col * cell + offset;
      const y = row * cell;
      const tone = 82 + Math.floor(r * 24);
      const green = tone + 6;
      const blue = tone - 4;
      gCtx.fillStyle = `rgb(${tone}, ${green}, ${blue})`;
      gCtx.fillRect(x + 2, y + 2, cell - 4, cell - 4);

      // Subtle bevel & stone grain
      const bumpVal = 138 + Math.floor(r * 35);
      gbCtx.fillStyle = `rgb(${bumpVal}, ${bumpVal}, ${bumpVal})`;
      gbCtx.fillRect(x + 3, y + 3, cell - 6, cell - 6);
    }
  }

  // Add subtle mossy speckles & micro-noise
  for (let i = 0; i < 1600; i++) {
    const rx = hash2d(i, 1) * 512;
    const ry = hash2d(i, 2) * 512;
    const size = 2 + hash2d(i, 3) * 5;
    const isMoss = hash2d(i, 4) > 0.68;
    gCtx.fillStyle = isMoss ? 'rgba(65, 92, 52, 0.25)' : 'rgba(35, 38, 34, 0.14)';
    gCtx.fillRect(rx, ry, size, size);

    const b = isMoss ? 110 : 165;
    gbCtx.fillStyle = `rgba(${b}, ${b}, ${b}, 0.22)`;
    gbCtx.fillRect(rx, ry, size, size);
  }

  const groundAlbedo = new THREE.CanvasTexture(gCanvas);
  groundAlbedo.colorSpace = THREE.SRGBColorSpace;
  groundAlbedo.wrapS = THREE.RepeatWrapping;
  groundAlbedo.wrapT = THREE.RepeatWrapping;
  groundAlbedo.repeat.set(9, 9);
  groundAlbedo.anisotropy = maxAnisotropy;

  const groundBump = new THREE.CanvasTexture(gbCanvas);
  groundBump.wrapS = THREE.RepeatWrapping;
  groundBump.wrapT = THREE.RepeatWrapping;
  groundBump.repeat.set(9, 9);
  groundBump.anisotropy = maxAnisotropy;

  // 2. Carved masonry / pillar stone texture
  const [sCanvas, sCtx] = makeCanvas(256);
  const [sbCanvas, sbCtx] = makeCanvas(256);
  sCtx.fillStyle = '#6f7378';
  sCtx.fillRect(0, 0, 256, 256);
  sbCtx.fillStyle = '#888888';
  sbCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 900; i++) {
    const rx = hash2d(i, 11) * 256;
    const ry = hash2d(i, 17) * 256;
    const w = 3 + hash2d(i, 23) * 14;
    const h = 2 + hash2d(i, 29) * 8;
    const v = 95 + Math.floor(hash2d(i, 31) * 38);
    sCtx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 4}, 0.35)`;
    sCtx.fillRect(rx, ry, w, h);
    sbCtx.fillStyle = `rgba(${v + 25}, ${v + 25}, ${v + 25}, 0.35)`;
    sbCtx.fillRect(rx, ry, w, h);
  }
  // Horizontal masonry grooves
  sCtx.fillStyle = 'rgba(32, 36, 40, 0.45)';
  sbCtx.fillStyle = '#383838';
  for (let y = 32; y < 256; y += 64) {
    sCtx.fillRect(0, y, 256, 3);
    sbCtx.fillRect(0, y, 256, 3);
  }

  const stoneAlbedo = new THREE.CanvasTexture(sCanvas);
  stoneAlbedo.colorSpace = THREE.SRGBColorSpace;
  stoneAlbedo.wrapS = THREE.RepeatWrapping;
  stoneAlbedo.wrapT = THREE.RepeatWrapping;
  stoneAlbedo.anisotropy = maxAnisotropy;

  const stoneBump = new THREE.CanvasTexture(sbCanvas);
  stoneBump.wrapS = THREE.RepeatWrapping;
  stoneBump.wrapT = THREE.RepeatWrapping;
  stoneBump.anisotropy = maxAnisotropy;

  // 3. Brushed metal micro-grain bump
  const [mCanvas, mCtx] = makeCanvas(128);
  mCtx.fillStyle = '#808080';
  mCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y++) {
    const v = 110 + Math.floor(hash2d(y, 99) * 36);
    mCtx.fillStyle = `rgb(${v},${v},${v})`;
    mCtx.fillRect(0, y, 128, 1);
  }
  const metalBrushBump = new THREE.CanvasTexture(mCanvas);
  metalBrushBump.wrapS = THREE.RepeatWrapping;
  metalBrushBump.wrapT = THREE.RepeatWrapping;

  // 4. Soft radial contact shadow
  const [cCanvas, cCtx] = makeCanvas(128);
  const grad = cCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(10, 12, 16, 0.65)');
  grad.addColorStop(0.55, 'rgba(10, 12, 16, 0.32)');
  grad.addColorStop(1, 'rgba(10, 12, 16, 0.0)');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(cCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  return {
    groundAlbedo,
    groundBump,
    stoneAlbedo,
    stoneBump,
    metalBrushBump,
    contactShadow,
  };
}
