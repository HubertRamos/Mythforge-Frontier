#!/usr/bin/env node
/**
 * MYTHFORGE FRONTIER — Pipeline oficial de importação e conversão de assets (.mfs -> .glb)
 * Uso:
 *   npx --yes tsx scripts/import-mfs-asset.mjs \
 *     --file ./pocao_teste.mfs \
 *     --id healing_potion_test \
 *     --name "Poção de Cura" \
 *     --category items \
 *     --subcategory consumables \
 *     --slug healing-potion \
 *     --visualId pocao_teste \
 *     --handScale 1.85 \
 *     --worldDropScale 2.5
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const OFFICIAL_CATEGORIES = new Set([
  'characters',
  'creatures',
  'weapons',
  'tools',
  'armor',
  'items',
  'furniture',
  'stations',
  'buildings',
  'environment',
]);

const OFFICIAL_SUBCATEGORIES = new Set(['consumables', 'resources', 'general']);

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = 'true';
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

function ensureFileReaderPolyfill() {
  if (typeof globalThis.FileReader !== 'undefined') return;
  globalThis.FileReader = class NodeFileReader {
    constructor() {
      this.result = null;
      this.onload = null;
      this.onloadend = null;
      this.onerror = null;
    }
    readAsArrayBuffer(blob) {
      Promise.resolve(blob.arrayBuffer())
        .then((buf) => {
          this.result = buf;
          const ev = { target: this };
          if (this.onload) this.onload(ev);
          if (this.onloadend) this.onloadend(ev);
        })
        .catch((err) => {
          if (this.onerror) this.onerror(err);
        });
    }
    readAsDataURL(blob) {
      Promise.resolve(blob.arrayBuffer())
        .then((buf) => {
          const mime = blob.type || 'application/octet-stream';
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${mime};base64,${b64}`;
          const ev = { target: this };
          if (this.onload) this.onload(ev);
          if (this.onloadend) this.onloadend(ev);
        })
        .catch((err) => {
          if (this.onerror) this.onerror(err);
        });
    }
  };
}

async function run() {
  const args = parseArgs(process.argv);
  const rootDir = process.cwd();

  if (!args.file) {
    console.error('Uso obrigatório: --file <caminho.mfs> --category <categoria> [--id ...] [--name ...] [--subcategory ...] [--slug ...]');
    process.exit(1);
  }

  const sourcePath = path.resolve(rootDir, args.file);
  if (!fs.existsSync(sourcePath)) {
    console.error(`Arquivo de entrada não encontrado: ${sourcePath}`);
    process.exit(1);
  }

  const category = args.category;
  if (!category || !OFFICIAL_CATEGORIES.has(category)) {
    console.error(
      `Categoria ausente ou inválida ("${category ?? ''}"). Informe explicitamente --category com uma das opções: ${Array.from(OFFICIAL_CATEGORIES).join(', ')}.`,
    );
    process.exit(1);
  }

  const subcategory = args.subcategory || (category === 'items' ? 'consumables' : 'general');
  if (category === 'items' && !OFFICIAL_SUBCATEGORIES.has(subcategory)) {
    console.error(
      `Subcategoria inválida para "items": "${subcategory}". Use: consumables ou resources.`,
    );
    process.exit(1);
  }

  const baseName = path.basename(sourcePath, path.extname(sourcePath));
  const visualId = args.visualId || baseName;
  const assetId = args.id || visualId;
  const displayName = args.name || baseName;
  const slug = args.slug || baseName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const version = args.version || '1.0.0';
  const handScale = Number(args.handScale || 1.85);
  const worldDropScale = Number(args.worldDropScale || 2.5);

  const { parseMfsText } = await import(
    pathToFileURL(path.resolve(rootDir, 'src/game/assets/mfsParser.ts')).href
  );
  const { compileMfsToObject3D } = await import(
    pathToFileURL(path.resolve(rootDir, 'src/game/assets/mfsGeometryCompiler.ts')).href
  );

  const rawText = fs.readFileSync(sourcePath, 'utf8');
  const parsed = parseMfsText(rawText);
  const compiled = compileMfsToObject3D(parsed);

  const relSubdir =
    category === 'items'
      ? path.join('public', 'assets', 'models', category, subcategory, slug)
      : path.join('public', 'assets', 'models', category, slug);
  const targetDir = path.resolve(rootDir, relSubdir);
  fs.mkdirSync(targetDir, { recursive: true });

  const targetMfsPath = path.join(targetDir, `${baseName}.mfs`);
  const targetGlbPath = path.join(targetDir, `${baseName}.glb`);

  // 1. Preserve original .mfs file untouched
  if (path.resolve(sourcePath) !== path.resolve(targetMfsPath)) {
    fs.copyFileSync(sourcePath, targetMfsPath);
  }

  // 2. Export compiled Three.js geometry/materials to optimized GLB
  ensureFileReaderPolyfill();
  const exporter = new GLTFExporter();
  const glbBuffer = await new Promise((resolve, reject) => {
    exporter.parse(
      compiled.group,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(Buffer.from(result));
        } else {
          reject(new Error('GLTFExporter não retornou binário GLB.'));
        }
      },
      (err) => reject(err),
      { binary: true },
    );
  });
  fs.writeFileSync(targetGlbPath, glbBuffer);

  // 3. Roundtrip validation via GLTFLoader
  const loader = new GLTFLoader();
  const ab = glbBuffer.buffer.slice(glbBuffer.byteOffset, glbBuffer.byteOffset + glbBuffer.byteLength);
  const reloaded = await loader.parseAsync(ab, '');
  let glbMeshCount = 0;
  let glbTriangleCount = 0;
  const glbBox = new THREE.Box3().setFromObject(reloaded.scene);
  reloaded.scene.traverse((obj) => {
    if (obj.isMesh) {
      glbMeshCount++;
      const idx = obj.geometry.getIndex();
      glbTriangleCount += idx ? idx.count / 3 : obj.geometry.getAttribute('position').count / 3;
    }
  });

  compiled.dispose();

  // 4. Update public/assets/models/asset-catalog.json cleanly (deduplicated by id)
  const catalogPath = path.resolve(rootDir, 'public/assets/models/asset-catalog.json');
  let catalog = { schemaVersion: '1.0.0', assets: [] };
  if (fs.existsSync(catalogPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      if (existing && Array.isArray(existing.assets)) {
        catalog = existing;
      }
    } catch {
      catalog = { schemaVersion: '1.0.0', assets: [] };
    }
  }

  const publicBase =
    category === 'items'
      ? `/assets/models/${category}/${subcategory}/${slug}`
      : `/assets/models/${category}/${slug}`;

  const record = {
    id: assetId,
    name: displayName,
    category,
    subcategory,
    visualId,
    originalPath: `${publicBase}/${baseName}.mfs`,
    convertedPath: `${publicBase}/${baseName}.glb`,
    sourceFormat: 'MYTHFORGE_MFS',
    convertedFormat: 'GLB',
    sourceSchemaVersion: parsed.version,
    dimensions: {
      voxels: {
        width: parsed.boundsVoxels.width,
        height: parsed.boundsVoxels.height,
        depth: parsed.boundsVoxels.depth,
      },
      meters: parsed.dimensionsMeters,
      voxelSizeMeters: parsed.voxelSizeMeters,
      baseUnitCm: parsed.baseUnitCm,
      unitVoxelCount: parsed.expandedVoxels.length,
      sourceEntryCount: parsed.sourceBoxCount,
    },
    scale: {
      native: parsed.transform.scale,
      hand: handScale,
      worldDrop: worldDropScale,
      preview: 1,
    },
    orientationDeg: parsed.transform.orientation,
    pivotMode: 'bottom-center',
    materials: parsed.materialIds,
    palette: parsed.paletteHex,
    importDate: new Date().toISOString().slice(0, 10),
    version,
    status: 'integrated',
  };

  const existingIdx = catalog.assets.findIndex((a) => a.id === assetId);
  if (existingIdx >= 0) {
    catalog.assets[existingIdx] = record;
  } else {
    catalog.assets.push(record);
  }
  fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');

  const size = new THREE.Vector3();
  glbBox.getSize(size);
  console.log(
    JSON.stringify(
      {
        status: 'OK',
        assetId,
        visualId,
        originalPath: record.originalPath,
        convertedPath: record.convertedPath,
        glbBytes: glbBuffer.byteLength,
        sourceEntries: parsed.sourceBoxCount,
        unitVoxels: parsed.expandedVoxels.length,
        exposedFaces: compiled.stats.exposedFaces,
        triangles: glbTriangleCount,
        meshes: glbMeshCount,
        glbMinY: Number(glbBox.min.y.toFixed(6)),
        glbSizeMeters: {
          x: Number(size.x.toFixed(6)),
          y: Number(size.y.toFixed(6)),
          z: Number(size.z.toFixed(6)),
        },
        catalogUpdated: catalogPath,
      },
      null,
      2,
    ),
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
