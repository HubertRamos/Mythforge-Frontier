import { BUILDING_PIECES, isDoorPiece } from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_CUPOLA_ROOF_HEIGHT,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_MONUMENTAL_WALL_HEIGHT,
  BUILDING_ROOF_HEIGHT,
  BUILDING_TALL_WALL_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BUILDING_WALL_THICKNESS,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from './buildingTypes';

export interface BronzeLanternShowcaseSummary {
  id: 'casa_lanterna_bronze';
  title: string;
  tierLabel: string;
  description: string;
  centerX: number;
  centerZ: number;
  signX: number;
  signZ: number;
  pieceCount: number;
  pieceBreakdown: { pieceId: BuildingPieceId; name: string; count: number }[];
}

const CELL = BUILDING_CELL_SIZE; // 3.0m
const F_H = BUILDING_FOUNDATION_HEIGHT; // 0.65m
const H = BUILDING_WALL_HEIGHT; // 2.60m
const TH = BUILDING_TALL_WALL_HEIGHT; // 3.60m
const MH = BUILDING_MONUMENTAL_WALL_HEIGHT; // 5.20m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m
const R_H = BUILDING_ROOF_HEIGHT; // 1.45m
const WR_H = 2.4; // roof_gable_wide height
const CUP_H = BUILDING_CUPOLA_ROOF_HEIGHT; // 2.80m
const WT = BUILDING_WALL_THICKNESS; // 0.28m

function rotateXZ(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: x * c + z * s,
    z: -x * s + z * c,
  };
}

/**
 * Casa da Lanterna de Bronze — Residência Modular Independente em 3×3 Células (9m × 9m)
 * Posicionada na Área F Sul (originX = 0.0, originZ = 84.0), separada das Casas 1, 2 e 3
 * por uma praça aberta de ~13m.
 *
 * Composição volumétrica e ajustes técnicos aplicados:
 * - Salão Nobre de pé-direito duplo (6m × 3m, 5,20m) ao Norte com frestas góticas e rosácea;
 *   asna `vault_hammerbeam` (D11) excluída para evitar incompatibilidade de suporte em 4,65m e
 *   intrusão das tesouras nas águas de `T01`, preservando vão livre monumental.
 * - Oficina Oeste de 1,5 pavimento (3m × 6m, 3,60m) com lareira e chaminé passando por `T07/T08`;
 *   fechamento oeste do 2º pavimento sob `T02` usa `wall_timber_tudor` cega (sem janelas na
 *   faixa 4,25..4,42m) sobre `cornice` e `wall_stone` sobre o arco da oficina.
 * - Galeria Central e Escadaria Nobre (`S01`) conectadas continuamente até o patamar `L03`,
 *   câmara da Torreta e sacada leste em balanço (`balcony` + `railing` de 6m com topos abertos).
 * - Cintamento com `cornice` em todo o perímetro de transição 3,25 -> 3,47m (incluindo fachada leste
 *   entre `D01` e `P09` sem obstruir `S01`), e pórtico sul `T12` rebaixado para 1 pavimento sobre `L02`
 *   (altura máxima 5,14m, livre de `T02` e da coroa `C01..C03`).
 */
export function buildArenaBronzeLanternHouse(
  originX = 0.0,
  originZ = 84.0,
): { instances: BuildingInstance[]; summary: BronzeLanternShowcaseSummary } {
  const houseId = 'casa_lanterna_bronze';
  const defaultAccent = '#b46b28';
  const items: BuildingInstance[] = [];
  let seq = 1;

  const add = (
    pieceId: BuildingPieceId,
    dx: number,
    y: number,
    dz: number,
    yaw = 0,
    opts?: { tier?: BuildingMaterialTier; accent?: string },
  ) => {
    const def = BUILDING_PIECES[pieceId];
    items.push({
      id: `${houseId}_p${seq++}`,
      pieceId,
      materialTier: opts?.tier ?? def.materialTier,
      culturalAccentHex: opts?.accent ?? defaultAccent,
      position: {
        x: Number((originX + dx).toFixed(4)),
        y: Number(y.toFixed(4)),
        z: Number((originZ + dz).toFixed(4)),
      },
      yaw,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
      isOpen: isDoorPiece(pieceId) ? false : undefined,
      settlementId: houseId,
    });
  };

  const facadeOrnamentOnWall = (
    wallDx: number,
    wallY: number,
    wallDz: number,
    wallYaw: number,
    opts?: { tier?: BuildingMaterialTier; accent?: string },
  ) => {
    const off = rotateXZ(0, -(WT * 0.5 + 0.14), wallYaw);
    add('facade_ornament', wallDx + off.x, wallY + 1.55, wallDz + off.z, wallYaw, opts);
  };

  const y1 = F_H; // 0.65m
  const f2 = y1 + H; // 3.25m
  const y2 = f2 + FL_H; // 3.47m
  const yW_roof = y1 + TH; // 4.25m
  const yH_roof = y1 + MH; // 5.85m
  const y3 = y2 + H; // 6.07m
  const yC_cupola = y3 + FL_H; // 6.29m
  const yC_spire = yC_cupola + CUP_H; // 9.09m

  // =========================================================================
  // 1. FUNDAÇÕES (3×3 = 9 células) E ESCADAS DE ACESSO EXTERNO (F10..F12)
  // =========================================================================
  for (const dx of [-CELL, 0, CELL]) {
    for (const dz of [-CELL, 0, CELL]) {
      add('foundation_stone', dx, 0, dz, 0, { tier: 'stone' });
    }
  }
  add('stair_stone', -3.0, 0, 5.25, 0, { tier: 'stone' }); // F10 — Pátio Sul
  add('stair_stone', 0.0, 0, 5.25, 0, { tier: 'stone' }); // F11 — Pórtico Sul
  add('stair_stone', -5.25, 0, 0.0, -Math.PI * 0.5, { tier: 'stone' }); // F12 — Oficina Oeste

  // =========================================================================
  // 2. SALÃO NOBRE DE PÉ-DIREITO DUPLO ((0,-3) e (+3,-3), y = 0.65 -> 5.85m)
  // =========================================================================
  // Fachada Norte e Leste monumentais com janelão mainelado (1,52m × 1,92m) no socket padrão y1 + 1,55
  add('wall_hall_lancet', 0.0, y1, -4.5, 0, { tier: 'stone' });
  add('window_tall_mullioned', 0.0, y1 + 1.55, -4.5, 0, { tier: 'stone' });
  add('wall_hall_lancet', 3.0, y1, -4.5, 0, { tier: 'stone' });
  add('window_tall_mullioned', 3.0, y1 + 1.55, -4.5, 0, { tier: 'stone' });

  // Fachada Leste do Salão
  add('wall_hall_lancet', 4.5, y1, -3.0, -Math.PI * 0.5, { tier: 'stone' });
  add('window_tall_mullioned', 4.5, y1 + 1.55, -3.0, -Math.PI * 0.5, { tier: 'stone' });

  // Divisória Oeste do Salão com Oficina: arco térreo + fechamento superior cego em pedra
  add('arch', -1.5, y1, -3.0, Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', -1.5, y1 + H, -3.0, Math.PI * 0.5, { tier: 'stone' });

  // Transição Sul do Salão (z = -1.5): vão (0,-1.5) aberto e arco ogival (+3,-1.5) à frente de S01
  add('arch_pointed_gothic', 3.0, y1, -1.5, 0, { tier: 'stone' });

  // Cobertura T01 e Empena Norte (y = 5.85 -> 8.25m; D11 excluída para vão livre limpo)
  add('wall_gable_wide', 1.5, yH_roof, -4.5, 0, { tier: 'wood' });
  add('window_rose', 1.5, yH_roof + 0.35, -4.5, 0, { tier: 'stone' });
  add('roof_gable_wide', 1.5, yH_roof, -3.0, 0, { tier: 'wood' });
  add('roof_ridge', 1.5, yH_roof + WR_H, -3.0, Math.PI * 0.5, { tier: 'stone' });

  // =========================================================================
  // 3. OFICINA OESTE ((-3,-3) e (-3,0), pé-direito 3,60m: y = 0.65 -> 4.25m)
  // =========================================================================
  add('wall_tall_stone', -3.0, y1, -4.5, 0, { tier: 'stone' });
  add('window_wall_tall', -4.5, y1, -3.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_tall_mullioned', -4.5, y1 + 1.15, -3.0, Math.PI * 0.5, { tier: 'stone' });
  add('doorframe_tall', -4.5, y1, 0.0, Math.PI * 0.5, { tier: 'stone' });
  add('door_tall', -4.5, y1, 0.0, Math.PI * 0.5, { tier: 'wood' });
  add('colonnade_arch_tall', -3.0, y1, 1.5, Math.PI, { tier: 'stone' });

  // Lareira (M01) e Chaminé (M02) alinhadas no eixo da oficina
  add('hearth_fireplace', -3.0, y1, -3.95, 0, { tier: 'stone' });
  add('chimney', -3.0, yW_roof, -3.6, 0, { tier: 'stone' });

  // Telhado em duas águas da Oficina (T07 e T08, cumeeira N-S)
  add('wall_gable', -3.0, yW_roof, -4.5, 0, { tier: 'wood' });
  add('wall_gable', -3.0, yW_roof, 1.5, Math.PI, { tier: 'wood' });
  add('roof_gable', -3.0, yW_roof, -3.0, 0, { tier: 'wood' });
  add('roof_gable', -3.0, yW_roof, 0.0, 0, { tier: 'wood' });
  add('roof_ridge', -3.0, yW_roof + R_H, -3.0, Math.PI * 0.5, { tier: 'stone' });
  add('roof_ridge', -3.0, yW_roof + R_H, 0.0, Math.PI * 0.5, { tier: 'stone' });

  // =========================================================================
  // 4. CORPO CENTRAL, ESCADARIA S01 E PÁTIO SUL TÉRREOS (y = 0.65 -> 3.25m)
  // =========================================================================
  // Circulação interna térrea
  add('arch', -1.5, y1, 0.0, Math.PI * 0.5, { tier: 'stone' }); // Oficina -> Galeria Central
  add('arch', 1.5, y1, 0.0, -Math.PI * 0.5, { tier: 'stone' }); // Galeria Central -> Escadaria S01
  add('doorframe_double', 0.0, y1, 1.5, 0, { tier: 'stone' }); // Portal Sul -> Galeria Central
  add('door_double', 0.0, y1, 1.5, 0, { tier: 'wood' });

  // Escadaria Nobre S01 subindo de Norte (-1.5) para Sul (+1.5) até L03
  add('stair_grand', 3.0, y1, 0.0, Math.PI, { tier: 'stone' });

  // Fachadas Leste e Sul térreas (inclui D01 e L12)
  add('window_wall', 4.5, y1, 0.0, -Math.PI * 0.5, { tier: 'wood' }); // D01
  add('window_shuttered', 4.5, y1 + 0.9, 0.0, -Math.PI * 0.5, { tier: 'wood' });
  add('wall_plaster', 4.5, y1, 3.0, -Math.PI * 0.5, { tier: 'wood' });
  facadeOrnamentOnWall(4.5, y1, 3.0, -Math.PI * 0.5, { tier: 'wood' });
  add('window_wall', 3.0, y1, 4.5, Math.PI, { tier: 'wood' }); // L12
  add('window_arched', 3.0, y1 + 0.9, 4.5, Math.PI, { tier: 'stone' });

  // Pórtico Sul (0,+3) e Pátio da Fonte (-3,+3)
  add('arch', 0.0, y1, 4.5, Math.PI, { tier: 'stone' });
  add('arch', -1.5, y1, 3.0, Math.PI * 0.5, { tier: 'stone' });
  add('arch', 1.5, y1, 3.0, -Math.PI * 0.5, { tier: 'stone' });
  add('railing', -4.5, y1, 3.0, Math.PI * 0.5, { tier: 'wood' });
  add('fountain_basin', -3.0, y1, 3.0, 0, { tier: 'arcane' }); // V05

  // =========================================================================
  // 5. SEGUNDO PAVIMENTO, CORNIJAS DE CINTAMENTO E SACADA LESTE (y = 3.25..6.07m)
  // =========================================================================
  add('floor', 0.0, f2, 0.0, 0, { tier: 'wood' }); // L01 — Galeria Superior
  add('floor', 0.0, f2, 3.0, 0, { tier: 'wood' }); // L02 — Laje do Pórtico Sul (base de T12)
  add('floor', 3.0, f2, 3.0, 0, { tier: 'wood' }); // L03 — Patamar de chegada de S01 e Torreta

  // Cornijas vedando toda a junta de 0,22m (3,25 -> 3,47m)
  add('cornice', -1.5, f2, 0.0, Math.PI * 0.5, { tier: 'stone' });
  add('cornice', 4.5, f2, 0.0, -Math.PI * 0.5, { tier: 'stone' }); // Junta Leste entre D01 e P09
  add('cornice', 0.0, f2, -1.5, 0, { tier: 'stone' });
  add('cornice', 3.0, f2, -1.5, 0, { tier: 'stone' });
  add('cornice', 0.0, f2, 4.5, Math.PI, { tier: 'stone' });
  add('cornice', -1.5, f2, 3.0, Math.PI * 0.5, { tier: 'stone' });
  add('cornice', 3.0, f2, 4.5, Math.PI, { tier: 'stone' });
  add('cornice', 4.5, f2, 3.0, -Math.PI * 0.5, { tier: 'stone' });

  // Fechamento superior sob T02 (y = 3.47 -> 6.07m)
  add('wall_timber_tudor', -1.5, y2, 0.0, Math.PI * 0.5, { tier: 'wood' }); // Parede Oeste 100% cega
  add('window_wall', 4.5, y2, 0.0, -Math.PI * 0.5, { tier: 'wood' }); // P09
  add('window_shuttered', 4.5, y2 + 0.9, 0.0, -Math.PI * 0.5, { tier: 'wood' });
  add('arch_pointed_gothic', 0.0, y2, -1.5, 0, { tier: 'stone' }); // Mirante para o Salão Nobre
  add('railing', 0.0, y2, -1.5, 0, { tier: 'wood' });
  add('wall_plaster', 3.0, y2, -1.5, 0, { tier: 'wood' });
  add('wall_timber_tudor', 0.0, y2, 1.5, Math.PI, { tier: 'wood' }); // Fecha também o fundo de T12
  add('arch', 3.0, y2, 1.5, Math.PI, { tier: 'stone' }); // Passagem livre S01 -> L03
  add('railing', 1.5, y2, 0.0, Math.PI * 0.5, { tier: 'wood' }); // Guarda-corpo do vão de S01

  // Câmara da Torreta no 2º pavimento (+3,+3)
  add('wall_stone', 1.5, y2, 3.0, Math.PI * 0.5, { tier: 'stone' }); // Parede cega junto ao beiral de T12
  add('window_wall_wide', 3.0, y2, 4.5, Math.PI, { tier: 'wood' });
  add('window_large', 3.0, y2 + 0.85, 4.5, Math.PI, { tier: 'wood' });
  add('doorframe', 4.5, y2, 3.0, -Math.PI * 0.5, { tier: 'wood' });
  add('door_ornate', 4.5, y2, 3.0, -Math.PI * 0.5, { tier: 'wood' });

  // Sacada Leste de 6m em balanço (balcony + railing com extremidades abertas)
  add('balcony', 5.25, f2, 0.0, -Math.PI * 0.5, { tier: 'wood' }); // V01
  add('balcony', 5.25, f2, 3.0, -Math.PI * 0.5, { tier: 'wood' }); // V02
  add('railing', 6.0, y2, 0.0, -Math.PI * 0.5, { tier: 'wood' }); // V03
  add('railing', 6.0, y2, 3.0, -Math.PI * 0.5, { tier: 'wood' }); // V04

  // Cobertura T02 (y = 6.07 -> 8.47m)
  add('wall_gable_wide', 1.5, y3, -1.5, 0, { tier: 'wood' });
  add('wall_gable_wide', 1.5, y3, 1.5, Math.PI, { tier: 'wood' });
  add('window_rose', 1.5, y3 + 0.35, 1.5, Math.PI, { tier: 'stone' });
  add('roof_gable_wide', 1.5, y3, 0.0, 0, { tier: 'wood' });
  add('roof_ridge', 1.5, y3 + WR_H, 0.0, Math.PI * 0.5, { tier: 'stone' });

  // Pórtico Sul T12 rebaixado para 1 pavimento sobre L02 (y = 3.47 -> 5.14m, sem interferir em T02/C01)
  add('wall_gable', 0.0, y2, 4.5, Math.PI, { tier: 'wood' });
  add('roof_gable', 0.0, y2, 3.0, 0, { tier: 'wood' });
  add('roof_ridge', 0.0, y2 + R_H, 3.0, Math.PI * 0.5, { tier: 'stone' });

  // =========================================================================
  // 6. COROA DA TORRETA E LANTERNA DE BRONZE ((+3,+3), y = 6.07 -> 11.44m)
  // =========================================================================
  add('floor_stone', 3.0, y3, 3.0, 0, { tier: 'stone' }); // C01
  add('cornice', 1.5, y3, 3.0, Math.PI * 0.5, { tier: 'stone' });
  add('cornice', 3.0, y3, 4.5, Math.PI, { tier: 'stone' });
  add('cornice', 4.5, y3, 3.0, -Math.PI * 0.5, { tier: 'stone' });
  add('roof_cupola_lantern', 3.0, yC_cupola, 3.0, 0, { tier: 'stone' }); // C02
  add('roof_spire', 3.0, yC_spire, 3.0, 0, { tier: 'metal' }); // C03

  // =========================================================================
  // 7. POSTES, ESTANDARTES E BRASEIROS
  // =========================================================================
  add('lantern_post', -4.85, 0, 5.35, Math.PI, { tier: 'metal' });
  add('lantern_post', 1.85, 0, 5.35, Math.PI, { tier: 'metal' });
  add('lantern_post', -5.35, 0, -1.85, -Math.PI * 0.5, { tier: 'metal' });
  add('lantern_post', -5.35, 0, 1.85, -Math.PI * 0.5, { tier: 'metal' });
  add('banner_standard', -0.9, 0, -5.05, Math.PI, { tier: 'wood' });
  add('banner_standard', 3.9, 0, -5.05, Math.PI, { tier: 'wood' });
  add('brazier_standing', -0.55, y1, -3.55, 0, { tier: 'metal' });
  add('brazier_standing', 3.55, y1, -3.55, 0, { tier: 'metal' });

  const counts = new Map<BuildingPieceId, number>();
  for (const item of items) {
    counts.set(item.pieceId, (counts.get(item.pieceId) ?? 0) + 1);
  }
  const pieceBreakdown = Array.from(counts.entries())
    .map(([pieceId, count]) => ({
      pieceId,
      name: BUILDING_PIECES[pieceId].name,
      count,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    instances: items,
    summary: {
      id: houseId,
      title: 'Casa da Lanterna de Bronze',
      tierLabel: 'Residência Nobre com Oficina e Torreta (3×3)',
      description:
        'Residência modular em pedra, enxaimel e bronze com salão de pé-direito duplo, oficina lateral com lareira e chaminé, pátio com fonte, escadaria nobre, sacada leste de 6m e cúpula-lanterna coroada por pináculo.',
      centerX: originX,
      centerZ: originZ,
      signX: originX - 3.2,
      signZ: originZ - 6.8,
      pieceCount: items.length,
      pieceBreakdown,
    },
  };
}
