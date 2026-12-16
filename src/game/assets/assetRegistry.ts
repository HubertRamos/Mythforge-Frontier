import {
  ExternalAssetRecord,
  OfficialAssetCategory,
  OfficialAssetSubcategory,
} from './assetTypes';

export const EXTERNAL_ASSET_REGISTRY: Record<string, ExternalAssetRecord> = {
  healing_potion_test: {
    id: 'healing_potion_test',
    name: 'Poção de Cura',
    category: 'items',
    subcategory: 'consumables',
    visualId: 'pocao_teste',
    originalPath: '/assets/models/items/consumables/healing-potion/pocao_teste.mfs',
    convertedPath: '/assets/models/items/consumables/healing-potion/pocao_teste.glb',
    sourceFormat: 'MYTHFORGE_MFS',
    convertedFormat: 'GLB',
    sourceSchemaVersion: '1.2.0',
    dimensions: {
      voxels: { width: 10, height: 6, depth: 10 },
      meters: { width: 0.08, height: 0.048, depth: 0.08 },
      voxelSizeMeters: 0.008,
      baseUnitCm: 0.8,
      unitVoxelCount: 184,
      sourceEntryCount: 144,
    },
    scale: {
      native: 1,
      hand: 1.85,
      worldDrop: 2.5,
      preview: 1,
    },
    orientationDeg: { x: 0, y: 0, z: 0 },
    pivotMode: 'bottom-center',
    materials: ['mat_matte_clay'],
    palette: ['#f1f5f9', '#b91c1c'],
    importDate: '2026-12-15',
    version: '1.0.0',
    status: 'integrated',
    notes:
      'Primeiro modelo 3D externo importado do MYTHFORGE VOXEL STUDIO (cálice branco translúcido com líquido vermelho de cura).',
  },
  player_player_modelo: {
    id: 'player_player_modelo',
    name: 'Novo Humanoide (Jogador)',
    category: 'characters',
    subcategory: 'general',
    visualId: 'player_modelo',
    originalPath: '/assets/models/characters/player/base/body/player_modelo.mfs',
    convertedPath: '/assets/models/characters/player/base/body/player_modelo.mfs',
    sourceFormat: 'MYTHFORGE_MFS',
    convertedFormat: 'MFS_RIG',
    sourceSchemaVersion: '1.4.0',
    dimensions: {
      voxels: { width: 28, height: 28, depth: 8 },
      meters: { width: 0.224, height: 0.224, depth: 0.064 },
      voxelSizeMeters: 0.008,
      baseUnitCm: 0.8,
      unitVoxelCount: 1068,
      sourceEntryCount: 79,
    },
    scale: {
      native: 1,
      hand: 1,
      worldDrop: 1,
      preview: 8.4375,
    },
    orientationDeg: { x: 0, y: 0, z: 0 },
    pivotMode: 'bottom-center',
    materials: ['mat_matte_clay'],
    palette: [
      '#292524',
      '#3f3f46',
      '#8f6543',
      '#eab308',
      '#3d1f0a',
      '#582f0e',
      '#c49d7d',
      '#d6b394',
    ],
    importDate: '2026-12-16',
    version: '1.1.0',
    status: 'integrated',
    notes:
      'Novo modelo oficial jogável importado do MYTHFORGE VOXEL STUDIO em formato .mfs v1.4.0 com hierarquia articulada de 26 juntas, túnica/cinto e 3 âncoras.',
  },
};

export function upsertExternalAssetRecord(
  record: ExternalAssetRecord,
  registry: Record<string, ExternalAssetRecord> = EXTERNAL_ASSET_REGISTRY,
): { action: 'inserted' | 'updated'; record: ExternalAssetRecord } {
  const existing = registry[record.id];
  const duplicateVisual = Object.values(registry).find(
    (entry) => entry.visualId === record.visualId && entry.id !== record.id,
  );
  if (duplicateVisual) {
    throw new Error(
      `Conflito de visualId "${record.visualId}" entre "${record.id}" e "${duplicateVisual.id}".`,
    );
  }
  registry[record.id] = { ...record };
  return {
    action: existing ? 'updated' : 'inserted',
    record: registry[record.id],
  };
}

export function getExternalAssetById(
  id: string | null | undefined,
): ExternalAssetRecord | null {
  if (!id) return null;
  return EXTERNAL_ASSET_REGISTRY[id] ?? null;
}

export function getExternalAssetByVisualId(
  visualId: string | null | undefined,
): ExternalAssetRecord | null {
  if (!visualId) return null;
  return (
    Object.values(EXTERNAL_ASSET_REGISTRY).find((entry) => entry.visualId === visualId) ?? null
  );
}

export function listExternalAssetsByCategory(
  category: OfficialAssetCategory,
  subcategory?: OfficialAssetSubcategory,
): ExternalAssetRecord[] {
  return Object.values(EXTERNAL_ASSET_REGISTRY).filter(
    (entry) =>
      entry.category === category &&
      (subcategory === undefined || entry.subcategory === subcategory),
  );
}

export function listAllExternalAssets(): ExternalAssetRecord[] {
  return Object.values(EXTERNAL_ASSET_REGISTRY);
}
