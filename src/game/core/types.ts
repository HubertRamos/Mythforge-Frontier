import type { BuildingHudSnapshot } from '../building/buildingTypes';
import type { CharacterAppearanceConfig } from '../character/characterAppearance';
import type { WaterBodyType } from '../world/hydrologyGenerator';

export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type CharacterState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'fall'
  | 'land'
  | 'swimIdle'
  | 'swim'
  | 'diveIdle'
  | 'dive'
  | 'defend'
  | 'dodge'
  | 'airDodge'
  | 'dashRecover'
  | 'attack1'
  | 'attack2'
  | 'attack3'
  | 'attack4'
  | 'attack5'
  | 'airAttack'
  | 'counterAttack'
  | 'bowDraw'
  | 'bowRelease'
  | 'bowRecover'
  | 'specialZ'
  | 'specialX'
  | 'specialC'
  | 'toolWork'
  | 'hurt'
  | 'death';

export type EnemyState =
  | 'idle'
  | 'chase'
  | 'strafe'
  | 'retreat'
  | 'windup'
  | 'attack'
  | 'recover'
  | 'hurt'
  | 'death';

export type EnemyAttackType = 'quick' | 'heavy';

export type WeaponCategory = 'melee' | 'ranged' | 'special';
export type AttackKind = 'light' | 'heavy' | 'ranged' | 'special';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ObstacleShape =
  | {
      id: string;
      kind: 'circle';
      x: number;
      z: number;
      radius: number;
      height: number;
      baseY?: number;
      label: string;
    }
  | {
      id: string;
      kind: 'box';
      x: number;
      z: number;
      halfWidth: number;
      halfDepth: number;
      height: number;
      baseY?: number;
      label: string;
      rotationY?: number;
    };

export interface TerrainZone {
  id: string;
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  elevation: number;
  rampEdge?: 'north' | 'south' | 'east' | 'west';
  rampLength?: number;
}

export interface InteractableDef {
  id: string;
  kind: 'waystone';
  name: string;
  x: number;
  z: number;
  radius: number;
  interactRange: number;
}

export interface ArenaBounds {
  radius: number;
}

export interface DodgeConfig {
  duration: number;
  activeEnd: number;
  cooldown: number;
  speed: number;
  distanceScale: number;
  invulnStart: number;
  invulnEnd: number;
}

export interface AirDodgeConfig {
  duration: number;
  activeEnd: number;
  speed: number;
  distanceScale: number;
  exitGlideSpeed: number;
}

export interface JumpConfig {
  velocity: number;
  gravity: number;
  landDuration: number;
  airControlScale: number;
}

export type SwordHitboxShape = 'arc' | 'thrust';

export type BowComboStepKind = 'quick' | 'charged' | 'multi';

export interface BowComboStep {
  step: 1 | 2 | 3;
  kind: BowComboStepKind;
  name: string;
  minDrawDuration: number;
  fullChargeDuration: number;
  releaseDuration: number;
  recoveryDuration: number;
  comboWindow: number;
  minArrowSpeed: number;
  maxArrowSpeed: number;
  minDamageScale: number;
  maxDamageScale: number;
  arrowCount: number;
  fanSpreadDeg: number;
  arrowGravity: number;
  projectileRadius: number;
  knockback: number;
  poiseDamage: number;
  moveSpeedScaleDuringDraw: number;
}

export type UnarmedStrikeKind =
  | 'punch_right'
  | 'punch_left'
  | 'hook'
  | 'elbow'
  | 'front_kick'
  | 'side_kick'
  | 'aerial_kick'
  | 'counter';

export interface SwordComboStep {
  step: number;
  name: string;
  stateName: 'attack1' | 'attack2' | 'attack3' | 'attack4' | 'attack5' | 'airAttack' | 'counterAttack';
  strikeKind?: UnarmedStrikeKind;
  shape: SwordHitboxShape;
  windup: number;
  activeDuration: number;
  recovery: number;
  comboWindow: number;
  range: number;
  halfArcRad: number;
  thrustHalfWidth: number;
  damage: number;
  damageMultiplier?: number;
  poiseDamage?: number;
  attackKind?: AttackKind;
  knockback: number;
  lungeSpeed: number;
  interruptsWindup?: boolean;
}

export interface CameraConfig {
  elevationDeg: number;
  azimuthDeg: number;
  fovDeg: number;
  defaultDistance: number;
  minDistance: number;
  maxDistance: number;
  followLambda: number;
  lookAheadFactor: number;
}

export type SpecialAttackKey = 'z' | 'x' | 'c';
export type SpecialActivationMode = 'instant' | 'chargeable';

export type WeaponIconId = 'ironbrand_sword' | 'oak_longbow' | 'building_bench';
export type AbilityIconId =
  | 'lightning_slash'
  | 'devastating_cleave'
  | 'rupture_wave'
  | 'explosive_arrow'
  | 'arrow_rain'
  | 'piercing_arrow'
  | 'unarmed_hook'
  | 'unarmed_spin_kick'
  | 'unarmed_knee'
  | 'unarmed_charged_punch'
  | 'unarmed_body_charge';
export type EquipmentKind =
  | 'sword'
  | 'bow'
  | 'weapon'
  | 'consumable'
  | 'material'
  | 'building_tool'
  | 'shovel'
  | 'pickaxe'
  | 'axe'
  | 'knife'
  | 'leveling_tool'
  | 'explosive';

export interface HotbarSlotHudView {
  slotIndex: number;
  itemId: string | null;
  itemName: string | null;
  iconId: string | null;
  kind: EquipmentKind | null;
  weaponCategory?: WeaponCategory | null;
  quantity?: number;
  durability?: number;
  maxDurability?: number;
}

export interface EquippedAbilityHudView {
  id: string;
  key: SpecialAttackKey;
  name: string;
  iconId: AbilityIconId;
  activationMode: SpecialActivationMode;
  cooldownRemaining: number;
  maxCooldown: number;
  cooldownRatio: number; // 0 = ready, 1 = just used
  isReady: boolean;
  isActive: boolean;
  isCharging: boolean;
  chargeRatio: number;
  isFullCharge: boolean;
}

export interface DamagePopupHudView {
  id: number;
  amount: number;
  screenX: number; // 0..1 viewport fraction
  screenY: number; // 0..1 viewport fraction
  isCritical: boolean;
  isHeavy: boolean;
  isPlayerHurt: boolean;
  isBlocked: boolean;
  ageRatio: number; // 0..1
}

export interface RangedAimHudState {
  active: boolean;
  isDrawing: boolean;
  reticleX: number; // 0..1 normalized viewport X
  reticleY: number; // 0..1 normalized viewport Y
  chargeRatio: number; // 0..1 bow draw charge
  comboStep: 0 | 1 | 2 | 3;
  comboStepKind: BowComboStepKind | null;
  blocked: boolean; // true when bow line-of-fire is blocked before target
  predictedScreenX: number | null; // 0..1 projected predicted impact
  predictedScreenY: number | null; // 0..1 projected predicted impact
  targetDistance: number | null;
}

export type InventoryEquipmentSlotKey =
  | 'head'
  | 'chest'
  | 'gloves'
  | 'legs'
  | 'boots'
  | 'mainHand'
  | 'offHand'
  | 'accessory1'
  | 'accessory2';

export interface InventoryHudStackView {
  itemId: string;
  quantity: number;
  durability?: number;
  maxDurability?: number;
}

export interface InventoryStatSummaryView {
  attackBonus: number;
  defenseBonus: number;
  maxHpBonus: number;
  critChanceBonus: number;
  moveSpeedBonus: number;
}

export interface InventoryArmorVisualView {
  hasHeadArmor: boolean;
  hasChestArmor: boolean;
  hasGlovesArmor: boolean;
  hasLegsArmor: boolean;
  hasBootsArmor: boolean;
  hasOffHandShield: boolean;
  hasOffHandQuiver: boolean;
  equippedWeaponId: string | null;
}

export interface InventoryHudSnapshot {
  backpackSlots: readonly (InventoryHudStackView | null)[];
  hotbarStacks: readonly (InventoryHudStackView | null)[];
  equipmentSlots: Record<InventoryEquipmentSlotKey, InventoryHudStackView | null>;
  usedBackpackSlots: number;
  backpackCapacity: number;
  equippedStats: InventoryStatSummaryView;
  armorVisual: InventoryArmorVisualView;
  environmentInfiniteCrafting: boolean;
  nearbyStationTypes?: readonly import('../crafting/craftingStations').CraftingStationType[];
}

export interface AquaticHudSnapshot {
  inWater: boolean;
  isSwimming: boolean;
  isUnderwater: boolean;
  isRecoveringOxygen: boolean;
  waterType: WaterBodyType;
  oxygen: number;
  maxOxygen: number;
  oxygenRatio: number;
  depth: number;
  submersionDepth: number;
  maxSafeDepth: number;
  pressureWarning: boolean;
  currentSpeed: number;
}

export interface TerraformingHudSnapshot {
  toolKind: 'shovel' | 'pickaxe' | 'axe' | 'knife' | 'leveling_tool' | 'explosive';
  toolName: string;
  targetMaterialLabel: string | null;
  targetDamageRatio: number;
  levelTargetY: number | null;
  carriedFillCount: number;
  statusMessage: string | null;
}

export interface WorkbenchHudSnapshot {
  active: boolean;
  phase: 'idle' | 'entering' | 'manipulating' | 'executing_operation' | 'output_ready' | 'exiting';
  stationType: import('../crafting/craftingStations').CraftingStationType;
  stationName: string | null;
  recipeBookOpen: boolean;
  bookPageIndex: number;
  bookTotalPages: number;
  bookSelectedGuideRecipeId: string | null;
  bookActiveRecipeDiscovered: boolean;
  bookActiveRecipeName: string | null;
  bookActiveCategoryLabel: string | null;
  recipeBook: import('../crafting/stationRecipeBook').StationRecipeBookSnapshot | null;
  grabbedItemId: string | null;
  grabbedItemName: string | null;
  selectedHotbarMaterialName: string | null;
  canWithdrawSelectedSlot: boolean;
  workSlots: readonly ({ itemId: string; itemName: string; quantity: number } | null)[];
  matchedRecipe: {
    id: string;
    outputItemId: string;
    outputName: string;
    outputQuantity: number;
    operationVerb: string;
    operationLabel: string;
  } | null;
  operationLabel: string | null;
  operationProgress: number;
  outputPending: {
    itemId: string;
    itemName: string;
    quantity: number;
  } | null;
  hoveredTargetLabel: string | null;
  statusMessage: string | null;
  campfireFuelHud?: import('../world/campfireSystem').CampfireHudSnapshot | null;
}

export interface DeathBackpackModalEntryView {
  entryIndex: number;
  itemId: string;
  itemName: string;
  iconId: string;
  quantity: number;
  durability?: number;
  maxDurability?: number;
  sourceArea: 'backpack' | 'hotbar' | 'equipment';
}

export interface DeathBackpackModalSnapshot {
  packId: string;
  x: number;
  y: number;
  z: number;
  floatingOnWater: boolean;
  entries: readonly DeathBackpackModalEntryView[];
  statusMessage: string | null;
}

export interface ChestModalSnapshot {
  chestId: string;
  label: string;
  slots: readonly (InventoryHudStackView | null)[];
  usedSlots: number;
  capacity: number;
  statusMessage: string | null;
}

export interface RespawnAnchorHudView {
  kind: 'starter_camp' | 'bed';
  label: string;
  bedStructureId?: string;
}

export interface StarterQuestHudView {
  questId: string;
  title: string;
  status: 'not_started' | 'active' | 'parcel_collected' | 'completed';
  rewardClaimed: boolean;
  rewardCoins: number;
  objectiveText: string | null;
  giverName: string;
}

export interface QuestDialogueModalSnapshot {
  questId: string;
  npcName: string;
  title: string;
  status: 'not_started' | 'active' | 'parcel_collected' | 'completed';
  rewardClaimed: boolean;
  rewardCoins: number;
  objectiveText: string | null;
  statusMessage: string | null;
}

export interface MerchantModalItemView {
  itemId: string;
  name: string;
  iconId: string;
  description: string;
  roleHint: string;
  price: number;
  canAfford: boolean;
  hasInventorySpace: boolean;
  disabledReason: string | null;
}

export interface MerchantModalSnapshot {
  merchantId: string;
  merchantName: string;
  playerCoins: number;
  items: readonly MerchantModalItemView[];
  statusMessage: string | null;
}

export interface WorldQuestMapMarker {
  id: string;
  kind: 'quest_giver' | 'merchant' | 'quest_parcel';
  label: string;
  x: number;
  y?: number;
  z: number;
}

export interface HUDStateSnapshot {
  phase: GamePhase;
  environmentMode: 'test_sandbox' | 'campaign';
  environmentLabel: string;
  playerHp: number;
  playerMaxHp: number;
  playerLevel: number | null;
  playerCoins: number;
  hotbarSlots: readonly HotbarSlotHudView[];
  selectedHotbarIndex: number;
  equippedWeaponName: string | null;
  equippedWeaponCategory: WeaponCategory | null;
  equippedAbilities: readonly EquippedAbilityHudView[];
  building: BuildingHudSnapshot;
  rangedAim: RangedAimHudState;
  inventoryOpen: boolean;
  inventoryVersion: number;
  inventory: InventoryHudSnapshot;
  activeZoneLabel: string | null;
  isDefending: boolean;
  comboStep: number;
  unarmedCounterReady?: boolean;
  unarmedGuardBroken?: boolean;
  unarmedPracticeHits?: number;
  damageDealt: number;
  damageTaken: number;
  elapsedSeconds: number;
  damagePopups: readonly DamagePopupHudView[];
  contextualInteractable?: {
    kind:
      | 'door'
      | 'waystone'
      | 'workbench'
      | 'forage'
      | 'death_backpack'
      | 'chest'
      | 'bed'
      | 'npc_quest'
      | 'npc_merchant'
      | 'quest_parcel';
    id: string;
    name: string;
    actionLabel: string;
    triggerKeyLabel?: string;
  } | null;
  buildingCursorFree?: boolean;
  aquatic?: AquaticHudSnapshot;
  terraforming?: TerraformingHudSnapshot | null;
  workbench?: WorkbenchHudSnapshot | null;
  deathBackpackCount?: number;
  deathBackpackModal?: DeathBackpackModalSnapshot | null;
  chestModal?: ChestModalSnapshot | null;
  activeRespawnAnchor?: RespawnAnchorHudView | null;
  starterQuest?: StarterQuestHudView | null;
  questDialogueModal?: QuestDialogueModalSnapshot | null;
  merchantModal?: MerchantModalSnapshot | null;
  persistenceWarning?: string | null;
  characterAppearance?: CharacterAppearanceConfig;
}
