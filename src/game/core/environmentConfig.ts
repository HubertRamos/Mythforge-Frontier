export type GameEnvironmentMode = 'test_sandbox' | 'campaign';

/**
 * Environment-level rules separating permanent development/test arenas from normal campaign progression.
 * Keeps infinite building supplies and open equipment testing strictly scoped to test maps.
 */
export interface GameEnvironmentConfig {
  mode: GameEnvironmentMode;
  label: string;
  /** Grants infinite building resources only when enabled for this arena */
  infiniteBuildingResources: boolean;
  /** Enforces material inventory deduction on placement when true */
  consumeBuildingMaterials: boolean;
  /** Allows placing all registered pieces immediately without unlock progression */
  unlockAllBuildingPieces: boolean;
  /** Pre-populates test weapons (Sword, Bow, etc.) into the hotbar for free testing */
  freeEquipmentTesting: boolean;
  /** Enables test combat conveniences such as Waystone enemy respawn/reset */
  allowSandboxEnemyTools: boolean;
  /** Pre-populates terraforming tools (shovel, pickaxe, leveler, explosives) in 3D open-world exploration */
  starterTerraformingKit?: boolean;
  /** Enables the unified auto-connecting & adaptive fortification wall system in the player catalog and bar */
  experimentalConnectableWalls?: boolean;
  /** Enables full Creative Free Building Mode + Architectural Learning tools */
  freeBuildMode?: boolean;
}

/**
 * Permanent Test Arena Configuration for the current Mythforge Frontier courtyard map.
 */
export const DEFAULT_TEST_ARENA_CONFIG: GameEnvironmentConfig = {
  mode: 'test_sandbox',
  label: 'Ambiente de Testes',
  infiniteBuildingResources: true,
  consumeBuildingMaterials: false,
  unlockAllBuildingPieces: true,
  freeEquipmentTesting: true,
  allowSandboxEnemyTools: true,
  experimentalConnectableWalls: true,
};

/**
 * Standard progression ruleset for normal gameplay maps outside the test arena.
 */
export const CAMPAIGN_STANDARD_CONFIG: GameEnvironmentConfig = {
  mode: 'campaign',
  label: 'Campanha',
  infiniteBuildingResources: false,
  consumeBuildingMaterials: true,
  unlockAllBuildingPieces: false,
  freeEquipmentTesting: false,
  allowSandboxEnemyTools: false,
  experimentalConnectableWalls: true,
};

/**
 * 3D Open-World exploration configuration reusing full combat, inventory, and building toolkit.
 */
export const WORLD_EXPLORATION_CONFIG: GameEnvironmentConfig = {
  mode: 'test_sandbox',
  label: 'Mundo 3D',
  infiniteBuildingResources: true,
  consumeBuildingMaterials: false,
  unlockAllBuildingPieces: true,
  freeEquipmentTesting: true,
  allowSandboxEnemyTools: false,
  starterTerraformingKit: true,
  experimentalConnectableWalls: true,
};

/**
 * Dedicated Free Building & Architectural/Urban Learning Mode configuration.
 */
export const FREE_BUILD_CONFIG: GameEnvironmentConfig = {
  mode: 'test_sandbox',
  label: 'Construção Livre',
  infiniteBuildingResources: true,
  consumeBuildingMaterials: false,
  unlockAllBuildingPieces: true,
  freeEquipmentTesting: true,
  allowSandboxEnemyTools: false,
  starterTerraformingKit: true,
  experimentalConnectableWalls: true,
  freeBuildMode: true,
};
