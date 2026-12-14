import * as THREE from 'three';
import {
  CraftingStationDefinition,
  getCraftingStationDef,
} from '../crafting/craftingStations';
import {
  StationRecipeBookEntry,
  StationRecipeBookSnapshot,
} from '../crafting/stationRecipeBook';
import { WorkbenchBookState } from '../crafting/workbenchSession';
import {
  BookSurfaceHandle,
  createReusableBookSurface,
  paintBookCoverCanvas,
  paintBookLeftPageCanvas,
  paintBookRightPageCanvas,
  paintTurningLeafCanvas,
} from './recipeBookPagePainter';

export const BOOK_TABLETOP_Y = 0.905;
export const BOOK_REST_LOCAL = { x: -0.50, y: BOOK_TABLETOP_Y, z: 0.04 } as const;
export const BOOK_OPEN_LOCAL = { x: 0.0, y: BOOK_TABLETOP_Y + 0.263, z: 0.315 } as const;

const PAGE_W = 0.21;
const PAGE_H = 0.275;
const COVER_W = 0.228;
const COVER_H = 0.292;
const COVER_THICK = 0.01;
const STACK_THICK = 0.016;
const SPINE_HALF = 0.014;

export const BOOK_CATEGORY_TABS: ReadonlyArray<{
  categoryLabel: string;
  shortLabel: string;
  colorHex: number;
}> = [
  { categoryLabel: 'Materiais', shortLabel: 'Mat', colorHex: 0x0f766e },
  { categoryLabel: 'Armaduras', shortLabel: 'Arm', colorHex: 0x991b1b },
  { categoryLabel: 'Armas', shortLabel: 'Armas', colorHex: 0xb45309 },
  { categoryLabel: 'Ferramentas', shortLabel: 'Ferr', colorHex: 0x1d4ed8 },
  { categoryLabel: 'Suprimentos', shortLabel: 'Supr', colorHex: 0x15803d },
];

export type BookSubTargetMeta =
  | { kind: 'book_prev_page'; label: string }
  | { kind: 'book_next_page'; label: string }
  | { kind: 'book_select_recipe'; label: string }
  | { kind: 'book_close'; label: string }
  | { kind: 'book_category_tab'; categoryLabel: string; label: string };

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function createBowedLeafGeometry(width: number, height: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 8, 1);
  // Rotate from XY to XZ facing +Y, and shift so spine hinge sits cleanly at x = 0
  geo.rotateX(-Math.PI / 2);
  geo.translate(width * 0.5, 0, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const u = Math.max(0, Math.min(1, x / width));
    // Gentle paper arch in middle of page
    pos.setY(i, Math.sin(u * Math.PI) * 0.018);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Articulated, interactive 3D medieval/fantasy Recipe Book resting on the left bench cradle
 * when closed and rising into a readable angled two-page spread when consulted.
 * Reuses fixed CanvasTexture surfaces & meshes across all page turns for zero runtime allocation spikes.
 */
export class PhysicalRecipeBook3D {
  public readonly cradleGroup = new THREE.Group();
  public readonly assemblyGroup = new THREE.Group();
  private readonly bookTiltGroup = new THREE.Group();
  private readonly rightWingPivot = new THREE.Group();
  private readonly leftWingPivot = new THREE.Group();
  private readonly frontCoverPivot = new THREE.Group();
  private readonly turningLeafPivot = new THREE.Group();

  private readonly leftPageMesh: THREE.Mesh;
  private readonly rightPageMesh: THREE.Mesh;
  private readonly turningLeafMesh: THREE.Mesh;
  private readonly ribbonMesh: THREE.Mesh;
  private readonly spineMesh: THREE.Mesh;
  private readonly spineRibMeshes: THREE.Mesh[] = [];

  private readonly frontCoverOuterMat: THREE.MeshStandardMaterial;
  private readonly coverLeatherMat: THREE.MeshStandardMaterial;
  private readonly spineLeatherMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly ribbonMat: THREE.MeshStandardMaterial;
  private readonly parchmentBlockMat: THREE.MeshStandardMaterial;
  private readonly leftPageMat: THREE.MeshStandardMaterial;
  private readonly rightPageMat: THREE.MeshStandardMaterial;
  private readonly turningLeafMat: THREE.MeshStandardMaterial;
  private readonly darkWoodMat: THREE.MeshStandardMaterial;
  private readonly hitboxMat: THREE.MeshBasicMaterial;
  private readonly tabMeshes: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; categoryLabel: string }[] = [];

  private readonly coverSurface: BookSurfaceHandle;
  private readonly leftPageSurface: BookSurfaceHandle;
  private readonly rightPageSurface: BookSurfaceHandle;
  private readonly leafSurface: BookSurfaceHandle;

  public readonly closedHitbox: THREE.Mesh;
  public readonly openHitboxes: THREE.Mesh[] = [];

  private readonly disposablesGeo: THREE.BufferGeometry[] = [];
  private readonly disposablesMat: THREE.Material[] = [];

  private lastStationType: string | null = null;

  constructor(
    darkWoodMat: THREE.MeshStandardMaterial,
    brassMat: THREE.MeshStandardMaterial,
    hitboxMat: THREE.MeshBasicMaterial,
  ) {
    this.darkWoodMat = darkWoodMat;
    this.brassMat = brassMat;
    this.hitboxMat = hitboxMat;

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposablesGeo.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.disposablesMat.push(m);
      return m;
    };

    this.coverSurface = createReusableBookSurface(768, 1024);
    this.leftPageSurface = createReusableBookSurface(1536, 2048);
    this.rightPageSurface = createReusableBookSurface(1536, 2048);
    this.leafSurface = createReusableBookSurface(768, 1024);

    this.coverLeatherMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x5c1d18,
        roughness: 0.84,
        metalness: 0.04,
        envMapIntensity: 0.28,
      }),
    );
    this.spineLeatherMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b120f,
        roughness: 0.88,
        metalness: 0.03,
        envMapIntensity: 0.24,
      }),
    );
    this.frontCoverOuterMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: this.coverSurface.texture,
        roughness: 0.86,
        metalness: 0.04,
        envMapIntensity: 0.25,
      }),
    );
    this.ribbonMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x991b1b,
        roughness: 0.84,
        metalness: 0.02,
        envMapIntensity: 0.22,
      }),
    );
    this.parchmentBlockMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdfd0ad,
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.14,
      }),
    );
    this.leftPageMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: this.leftPageSurface.texture,
        emissive: 0xfff3dc,
        emissiveMap: this.leftPageSurface.texture,
        emissiveIntensity: 0.12,
        roughness: 0.97,
        metalness: 0.0,
        envMapIntensity: 0.10,
      }),
    );
    this.rightPageMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: this.rightPageSurface.texture,
        emissive: 0xfff3dc,
        emissiveMap: this.rightPageSurface.texture,
        emissiveIntensity: 0.12,
        roughness: 0.97,
        metalness: 0.0,
        envMapIntensity: 0.10,
      }),
    );
    this.turningLeafMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: this.leafSurface.texture,
        emissive: 0xfff3dc,
        emissiveMap: this.leafSurface.texture,
        emissiveIntensity: 0.10,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.10,
        side: THREE.DoubleSide,
      }),
    );

    // 1. Wooden resting cradle anchored flush on the bench tabletop
    this.cradleGroup.name = 'RecipeBookWoodenCradle';
    this.cradleGroup.position.set(BOOK_REST_LOCAL.x, BOOK_TABLETOP_Y, BOOK_REST_LOCAL.z);
    this.cradleGroup.rotation.y = 0.24;

    const cradleBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.012, 0.32)), this.darkWoodMat);
    cradleBase.position.set(0, 0.006, 0);
    cradleBase.castShadow = true;
    cradleBase.receiveShadow = true;
    this.cradleGroup.add(cradleBase);

    const cradleLip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.014, 0.014)), this.brassMat);
    cradleLip.position.set(0, 0.014, 0.152);
    cradleLip.receiveShadow = true;
    this.cradleGroup.add(cradleLip);

    // Closed hitbox sits directly over the cradle
    this.closedHitbox = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.34, 0.14, 0.34)),
      this.hitboxMat,
    );
    this.closedHitbox.position.set(BOOK_REST_LOCAL.x, BOOK_TABLETOP_Y + 0.055, BOOK_REST_LOCAL.z);
    this.closedHitbox.userData.wbTarget = {
      kind: 'recipe_book',
      label: 'Abrir Livro de Receitas [L]',
      localPos: new THREE.Vector3(BOOK_REST_LOCAL.x, BOOK_TABLETOP_Y + 0.05, BOOK_REST_LOCAL.z),
    };

    // 2. Articulated book assembly
    this.assemblyGroup.name = 'WorkbenchPhysicalRecipeBook';
    this.assemblyGroup.add(this.bookTiltGroup);

    // Ribbed spine centered at x = 0 of bookTiltGroup
    this.spineMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(SPINE_HALF * 2, COVER_THICK * 2.2, COVER_H)),
      this.spineLeatherMat,
    );
    this.spineMesh.position.set(0, COVER_THICK * 0.6, 0);
    this.spineMesh.castShadow = true;
    this.bookTiltGroup.add(this.spineMesh);

    const spineRibGeo = trackGeo(new THREE.BoxGeometry(SPINE_HALF * 2.15, COVER_THICK * 2.4, 0.014));
    for (const rz of [-0.095, -0.032, 0.032, 0.095]) {
      const rib = new THREE.Mesh(spineRibGeo, this.spineLeatherMat);
      rib.position.set(0, COVER_THICK * 0.6, rz);
      this.bookTiltGroup.add(rib);
      this.spineRibMeshes.push(rib);
    }

    const coverGeo = trackGeo(new THREE.BoxGeometry(COVER_W, COVER_THICK, COVER_H));
    const stackGeo = trackGeo(new THREE.BoxGeometry(PAGE_W, STACK_THICK, PAGE_H));
    const pageSurfaceGeo = trackGeo(new THREE.PlaneGeometry(PAGE_W - 0.004, PAGE_H - 0.006));
    pageSurfaceGeo.rotateX(-Math.PI / 2);
    const cornerGeo = trackGeo(new THREE.BoxGeometry(0.026, COVER_THICK + 0.004, 0.026));

    // Right Wing (Back cover + Right parchment stack + Right page face)
    this.rightWingPivot.position.set(SPINE_HALF * 0.5, 0, 0);
    this.bookTiltGroup.add(this.rightWingPivot);

    const backCover = new THREE.Mesh(coverGeo, this.coverLeatherMat);
    backCover.position.set(COVER_W * 0.5, 0, 0);
    backCover.castShadow = true;
    backCover.receiveShadow = true;
    this.rightWingPivot.add(backCover);

    for (const cz of [-COVER_H * 0.45, COVER_H * 0.45]) {
      const brassCorner = new THREE.Mesh(cornerGeo, this.brassMat);
      brassCorner.position.set(COVER_W - 0.014, 0.001, cz);
      this.rightWingPivot.add(brassCorner);
    }

    const rightStack = new THREE.Mesh(stackGeo, this.parchmentBlockMat);
    rightStack.position.set(PAGE_W * 0.5 + 0.004, COVER_THICK * 0.5 + STACK_THICK * 0.5, 0);
    rightStack.castShadow = true;
    rightStack.receiveShadow = true;
    this.rightWingPivot.add(rightStack);

    this.rightPageMesh = new THREE.Mesh(pageSurfaceGeo, this.rightPageMat);
    this.rightPageMesh.position.set(PAGE_W * 0.5 + 0.004, COVER_THICK * 0.5 + STACK_THICK + 0.0015, 0);
    this.rightPageMesh.receiveShadow = true;
    this.rightWingPivot.add(this.rightPageMesh);

    // Protruding Right-Edge Category Bookmark Tabs
    const tabGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.004, 0.038));
    BOOK_CATEGORY_TABS.forEach((tab, idx) => {
      const mat = trackMat(
        new THREE.MeshStandardMaterial({
          color: tab.colorHex,
          roughness: 0.82,
          metalness: 0.03,
          envMapIntensity: 0.24,
        }),
      );
      const tabMesh = new THREE.Mesh(tabGeo, mat);
      const tz = -0.104 + idx * 0.052;
      tabMesh.position.set(PAGE_W + 0.011, COVER_THICK * 0.5 + STACK_THICK * 0.7, tz);
      tabMesh.receiveShadow = true;
      this.rightWingPivot.add(tabMesh);
      this.tabMeshes.push({ mesh: tabMesh, mat, categoryLabel: tab.categoryLabel });

      const tabHit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.052, 0.055, 0.046)), this.hitboxMat);
      tabHit.position.set(PAGE_W + 0.018, COVER_THICK * 0.5 + STACK_THICK + 0.01, tz);
      tabHit.userData.wbBookTarget = {
        kind: 'book_category_tab',
        categoryLabel: tab.categoryLabel,
        label: `Categoria: ${tab.categoryLabel}`,
      } satisfies BookSubTargetMeta;
      this.rightWingPivot.add(tabHit);
      this.openHitboxes.push(tabHit);
    });

    // Left Wing (Left parchment stack + Left page face)
    this.leftWingPivot.position.set(-SPINE_HALF * 0.5, 0, 0);
    this.bookTiltGroup.add(this.leftWingPivot);

    const leftStack = new THREE.Mesh(stackGeo, this.parchmentBlockMat);
    leftStack.position.set(-PAGE_W * 0.5 - 0.004, COVER_THICK * 0.5 + STACK_THICK * 0.5, 0);
    leftStack.castShadow = true;
    leftStack.receiveShadow = true;
    this.leftWingPivot.add(leftStack);

    this.leftPageMesh = new THREE.Mesh(pageSurfaceGeo, this.leftPageMat);
    this.leftPageMesh.position.set(-PAGE_W * 0.5 - 0.004, COVER_THICK * 0.5 + STACK_THICK + 0.0015, 0);
    this.leftPageMesh.receiveShadow = true;
    this.leftWingPivot.add(this.leftPageMesh);

    // Hinged Front Cover (rotates -Math.PI when closed on top of right stack -> +0.10 when open on left)
    this.frontCoverPivot.position.set(-SPINE_HALF * 0.5, 0, 0);
    this.bookTiltGroup.add(this.frontCoverPivot);

    const frontCover = new THREE.Mesh(coverGeo, this.coverLeatherMat);
    frontCover.position.set(-COVER_W * 0.5, 0, 0);
    frontCover.castShadow = true;
    frontCover.receiveShadow = true;
    this.frontCoverPivot.add(frontCover);

    // Outer textured leather plaque facing -Y when open (so it faces +Y on top when closed!)
    const coverArtGeo = trackGeo(new THREE.PlaneGeometry(COVER_W - 0.006, COVER_H - 0.008));
    coverArtGeo.rotateX(Math.PI / 2); // Normal faces -Y in local frontCoverPivot
    const coverArtMesh = new THREE.Mesh(coverArtGeo, this.frontCoverOuterMat);
    coverArtMesh.position.set(-COVER_W * 0.5, -COVER_THICK * 0.5 - 0.001, 0);
    coverArtMesh.castShadow = true;
    coverArtMesh.receiveShadow = true;
    this.frontCoverPivot.add(coverArtMesh);

    for (const cz of [-COVER_H * 0.45, COVER_H * 0.45]) {
      const fCorner = new THREE.Mesh(cornerGeo, this.brassMat);
      fCorner.position.set(-COVER_W + 0.014, -0.001, cz);
      this.frontCoverPivot.add(fCorner);
    }

    // Brass clasp lock on outer fore-edge
    const clasp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.018, 0.044)), this.brassMat);
    clasp.position.set(-COVER_W - 0.002, -COVER_THICK * 0.3, 0);
    this.frontCoverPivot.add(clasp);

    // Curved Turning Leaf hinged above the spine gutter
    this.turningLeafPivot.position.set(0, COVER_THICK * 0.5 + STACK_THICK + 0.004, 0);
    this.bookTiltGroup.add(this.turningLeafPivot);
    const leafGeo = trackGeo(createBowedLeafGeometry(PAGE_W - 0.004, PAGE_H - 0.008));
    this.turningLeafMesh = new THREE.Mesh(leafGeo, this.turningLeafMat);
    this.turningLeafMesh.castShadow = true;
    this.turningLeafMesh.receiveShadow = true;
    this.turningLeafPivot.add(this.turningLeafMesh);
    this.turningLeafMesh.visible = false;

    // Silk Bookmark Ribbon resting cleanly from bottom of spine
    this.ribbonMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.015, 0.003, 0.085)),
      this.ribbonMat,
    );
    this.ribbonMesh.position.set(0.005, COVER_THICK * 0.5 + STACK_THICK * 0.4, COVER_H * 0.5 + 0.025);
    this.ribbonMesh.rotation.x = 0.28;
    this.ribbonMesh.castShadow = true;
    this.ribbonMesh.receiveShadow = true;
    this.bookTiltGroup.add(this.ribbonMesh);

    // Interactive Open-Book Sub-Hitboxes (parented in bookTiltGroup so they always track reading tilt;
    // slightly overlap across the center spine x = 0 so rays never slip through the gutter to slots underneath)
    const selectGuideHit = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(PAGE_W + 0.012, 0.052, PAGE_H * 0.74)),
      this.hitboxMat,
    );
    selectGuideHit.position.set(-PAGE_W * 0.5 - 0.002, COVER_THICK * 0.5 + STACK_THICK + 0.016, -PAGE_H * 0.13);
    selectGuideHit.userData.wbBookTarget = {
      kind: 'book_select_recipe',
      label: 'Fixar / Soltar Guia na Grade [F]',
    } satisfies BookSubTargetMeta;
    this.bookTiltGroup.add(selectGuideHit);
    this.openHitboxes.push(selectGuideHit);

    const prevPageHit = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(PAGE_W + 0.012, 0.052, PAGE_H * 0.28)),
      this.hitboxMat,
    );
    prevPageHit.position.set(-PAGE_W * 0.5 - 0.002, COVER_THICK * 0.5 + STACK_THICK + 0.016, PAGE_H * 0.36);
    prevPageHit.userData.wbBookTarget = {
      kind: 'book_prev_page',
      label: 'Página Anterior [A]',
    } satisfies BookSubTargetMeta;
    this.bookTiltGroup.add(prevPageHit);
    this.openHitboxes.push(prevPageHit);

    const closeHit = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(PAGE_W * 0.46, 0.056, PAGE_H * 0.24)),
      this.hitboxMat,
    );
    closeHit.position.set(PAGE_W * 0.76, COVER_THICK * 0.5 + STACK_THICK + 0.028, -PAGE_H * 0.38);
    closeHit.userData.wbBookTarget = {
      kind: 'book_close',
      label: 'Fechar Livro [L]',
    } satisfies BookSubTargetMeta;
    this.bookTiltGroup.add(closeHit);
    this.openHitboxes.push(closeHit);

    const nextPageHit = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(PAGE_W + 0.012, 0.050, PAGE_H)),
      this.hitboxMat,
    );
    nextPageHit.position.set(PAGE_W * 0.5 + 0.002, COVER_THICK * 0.5 + STACK_THICK + 0.015, 0);
    nextPageHit.userData.wbBookTarget = {
      kind: 'book_next_page',
      label: 'Próxima Página [D]',
    } satisfies BookSubTargetMeta;
    this.bookTiltGroup.add(nextPageHit);
    this.openHitboxes.push(nextPageHit);
  }

  public getStationPagesEntry(
    snapshot: StationRecipeBookSnapshot | null,
    pageIndex: number,
  ): StationRecipeBookEntry | null {
    if (!snapshot || snapshot.entries.length === 0) return null;
    const clamped = Math.max(0, Math.min(snapshot.entries.length - 1, pageIndex));
    return snapshot.entries[clamped] ?? null;
  }

  public sync(
    station: CraftingStationDefinition | undefined,
    bookState: WorkbenchBookState,
    snapshot: StationRecipeBookSnapshot | null,
    elapsed: number,
  ): void {
    const resolvedStation = station ?? getCraftingStationDef(snapshot?.station.type);
    const theme = resolvedStation.bookTheme;

    if (this.lastStationType !== resolvedStation.type) {
      this.lastStationType = resolvedStation.type;
      this.coverLeatherMat.color.setHex(theme.coverColorHex);
      this.spineLeatherMat.color.setHex(theme.spineColorHex);
      this.ribbonMat.color.setHex(theme.ribbonColorHex);
      paintBookCoverCanvas(this.coverSurface, resolvedStation);
      paintTurningLeafCanvas(this.leafSurface, resolvedStation);
    }

    const openBlend = smoothstep01(bookState.openBlend);
    const pageLiftBlend = smoothstep01((openBlend - 0.14) / 0.86);

    // Closed position sits flush centered on the left wooden cradle; open stance elevates & tilts cleanly toward player
    const closedOriginX = BOOK_REST_LOCAL.x - COVER_W * 0.45;
    const closedOriginY = BOOK_TABLETOP_Y + 0.018;
    const closedOriginZ = BOOK_REST_LOCAL.z;

    const floatBob = openBlend > 0.8 ? Math.sin(elapsed * 2.1) * 0.0025 * openBlend : 0;
    this.assemblyGroup.position.set(
      THREE.MathUtils.lerp(closedOriginX, BOOK_OPEN_LOCAL.x, openBlend),
      THREE.MathUtils.lerp(closedOriginY, BOOK_OPEN_LOCAL.y + floatBob, openBlend),
      THREE.MathUtils.lerp(closedOriginZ, BOOK_OPEN_LOCAL.z, openBlend),
    );

    this.assemblyGroup.rotation.set(
      THREE.MathUtils.lerp(0.0, 0.83, openBlend),
      THREE.MathUtils.lerp(0.24, 0.0, openBlend),
      0.0,
    );

    // Cover opening hinge: -Math.PI (closed flat atop stack) -> +0.11 (slight V spread)
    const frontCoverAngle = THREE.MathUtils.lerp(-Math.PI, 0.11, openBlend);
    this.frontCoverPivot.rotation.z = frontCoverAngle;
    this.frontCoverPivot.position.y = THREE.MathUtils.lerp(
      COVER_THICK * 0.5 + STACK_THICK + 0.005,
      0.0,
      openBlend,
    );

    // Left stack unfolds inside cover once cover passes halfway
    this.leftWingPivot.visible = pageLiftBlend > 0.08;
    this.leftWingPivot.rotation.z = THREE.MathUtils.lerp(-Math.PI * 0.5, 0.11, pageLiftBlend);
    this.rightWingPivot.rotation.z = THREE.MathUtils.lerp(0.0, -0.11, openBlend);

    // Show printed parchment spreads once cover opens
    const spreadVisible = openBlend > 0.22;
    this.leftPageMesh.visible = spreadVisible;
    this.rightPageMesh.visible = spreadVisible;
    this.ribbonMesh.visible = true;

    // Turning leaf animation
    if (spreadVisible && bookState.turnDirection !== 0) {
      this.turningLeafMesh.visible = true;
      const p = smoothstep01(bookState.turnProgress);
      const startAngle = bookState.turnDirection > 0 ? -0.10 : Math.PI + 0.10;
      const endAngle = bookState.turnDirection > 0 ? Math.PI + 0.10 : -0.10;
      this.turningLeafPivot.rotation.z = THREE.MathUtils.lerp(startAngle, endAngle, p);
      // Slight subtle curvature swell at mid-turn without allocating geometry
      this.turningLeafMesh.scale.y = 1.0 + Math.sin(p * Math.PI) * 1.35;
    } else {
      this.turningLeafMesh.visible = false;
    }

    // Repaint reusable 2-page textures ONLY when visible content signature changes
    if (spreadVisible && snapshot) {
      const total = Math.max(1, snapshot.entries.length);
      const pageIdx = Math.max(0, Math.min(total - 1, bookState.currentPageIndex));
      const entry = this.getStationPagesEntry(snapshot, pageIdx);
      const isGuide = Boolean(entry && bookState.selectedGuideRecipeId === entry.recipeId);

      paintBookLeftPageCanvas(
        this.leftPageSurface,
        resolvedStation,
        entry,
        pageIdx,
        total,
        isGuide,
        snapshot.infiniteResources,
      );
      paintBookRightPageCanvas(
        this.rightPageSurface,
        resolvedStation,
        entry,
        pageIdx,
        total,
      );

      const activeCategory = entry?.categoryLabel ?? '';
      for (const tab of this.tabMeshes) {
        const isActiveTab = tab.categoryLabel === activeCategory;
        tab.mesh.position.x = PAGE_W + (isActiveTab ? 0.017 : 0.010);
      }
    }
  }

  public getMaterials(): THREE.Material[] {
    return this.disposablesMat.filter((m) => m instanceof THREE.MeshStandardMaterial);
  }

  public dispose(): void {
    this.coverSurface.dispose();
    this.leftPageSurface.dispose();
    this.rightPageSurface.dispose();
    this.leafSurface.dispose();
    this.disposablesGeo.forEach((g) => g.dispose());
    this.disposablesMat.forEach((m) => m.dispose());
  }
}
