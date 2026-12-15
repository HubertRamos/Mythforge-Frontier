import * as THREE from 'three';

export interface VoxelCell {
  colorHex: number;
  materialGroup: number;
}

export interface CompiledVoxelMeshStats {
  voxelCount: number;
  exposedFaceCount: number;
  triangleCount: number;
  bounds: THREE.Box3;
}

export interface CompiledVoxelResult {
  geometry: THREE.BufferGeometry;
  stats: CompiledVoxelMeshStats;
}

interface FaceDef {
  dir: readonly [number, number, number];
  /** Four corner offsets around a unit voxel [0..1]^3 in CCW order looking toward the face from outside. */
  corners: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  /** Tangent axes (u, v) on the face plane for vertex AO neighbor sampling. */
  uAxis: readonly [number, number, number];
  vAxis: readonly [number, number, number];
  /** Corner signs along (u, v) corresponding to corners[0..3] in [-1, +1]. */
  uvSigns: readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  faceShade: number;
}

/**
 * Six cardinal cube faces with strictly outward CCW winding and tangent axes for voxel vertex AO.
 */
const CUBE_FACES: readonly FaceDef[] = [
  // +X (Right)
  {
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
    uvSigns: [
      [1, -1],
      [-1, -1],
      [-1, 1],
      [1, 1],
    ],
    faceShade: 0.97,
  },
  // -X (Left)
  {
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
    uvSigns: [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ],
    faceShade: 0.97,
  },
  // +Y (Top)
  {
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    uvSigns: [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ],
    faceShade: 1.03,
  },
  // -Y (Bottom)
  {
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    uvSigns: [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ],
    faceShade: 0.86,
  },
  // +Z (Front)
  {
    dir: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
    uvSigns: [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ],
    faceShade: 1.0,
  },
  // -Z (Back)
  {
    dir: [0, 0, -1],
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
    uvSigns: [
      [1, -1],
      [-1, -1],
      [-1, 1],
      [1, 1],
    ],
    faceShade: 0.95,
  },
];

function keyFor(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/**
 * Sparse 3D integer voxel occupancy grid used to sculpt real volumetric 3D voxel geometry
 * with hidden-face culling and per-vertex ambient occlusion.
 */
export class VoxelGrid {
  private readonly cells = new Map<string, { x: number; y: number; z: number; cell: VoxelCell }>();

  public set(x: number, y: number, z: number, colorHex: number, materialGroup = 0): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    this.cells.set(keyFor(ix, iy, iz), {
      x: ix,
      y: iy,
      z: iz,
      cell: { colorHex, materialGroup },
    });
  }

  public remove(x: number, y: number, z: number): void {
    this.cells.delete(keyFor(Math.round(x), Math.round(y), Math.round(z)));
  }

  public has(x: number, y: number, z: number): boolean {
    return this.cells.has(keyFor(Math.round(x), Math.round(y), Math.round(z)));
  }

  public get(x: number, y: number, z: number): VoxelCell | undefined {
    return this.cells.get(keyFor(Math.round(x), Math.round(y), Math.round(z)))?.cell;
  }

  public fillBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    colorHex: number,
    materialGroup = 0,
  ): void {
    const minX = Math.min(Math.round(x0), Math.round(x1));
    const maxX = Math.max(Math.round(x0), Math.round(x1));
    const minY = Math.min(Math.round(y0), Math.round(y1));
    const maxY = Math.max(Math.round(y0), Math.round(y1));
    const minZ = Math.min(Math.round(z0), Math.round(z1));
    const maxZ = Math.max(Math.round(z0), Math.round(z1));

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          this.set(x, y, z, colorHex, materialGroup);
        }
      }
    }
  }

  public clearBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
  ): void {
    const minX = Math.min(Math.round(x0), Math.round(x1));
    const maxX = Math.max(Math.round(x0), Math.round(x1));
    const minY = Math.min(Math.round(y0), Math.round(y1));
    const maxY = Math.max(Math.round(y0), Math.round(y1));
    const minZ = Math.min(Math.round(z0), Math.round(z1));
    const maxZ = Math.max(Math.round(z0), Math.round(z1));

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          this.remove(x, y, z);
        }
      }
    }
  }

  public size(): number {
    return this.cells.size;
  }

  public entries(): IterableIterator<{ x: number; y: number; z: number; cell: VoxelCell }> {
    return this.cells.values();
  }
}

export interface CompileVoxelOptions {
  /** Edge length in meters of a single cubic voxel (default 0.032m). */
  voxelSize?: number;
  /** Pivot in voxel coordinates (e.g. [0, 0, 0] puts voxel x=[0..1] starting at world x=0). */
  pivotVoxel?: readonly [number, number, number];
  /** Ambient occlusion darkening intensity at concave voxel edges (0 = off, 0.24 = crisp voxel AO). */
  aoStrength?: number;
}

interface GroupAccumulator {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
  vertexCount: number;
  faceCount: number;
}

const _tmpColor = new THREE.Color();

function computeCornerAo(
  grid: VoxelGrid,
  vx: number,
  vy: number,
  vz: number,
  face: FaceDef,
  su: number,
  sv: number,
  aoStrength: number,
): number {
  const nx = vx + face.dir[0];
  const ny = vy + face.dir[1];
  const nz = vz + face.dir[2];

  const s1 = grid.has(
    nx + face.uAxis[0] * su,
    ny + face.uAxis[1] * su,
    nz + face.uAxis[2] * su,
  )
    ? 1
    : 0;
  const s2 = grid.has(
    nx + face.vAxis[0] * sv,
    ny + face.vAxis[1] * sv,
    nz + face.vAxis[2] * sv,
  )
    ? 1
    : 0;

  let occ = 0;
  if (s1 === 1 && s2 === 1) {
    occ = 3;
  } else {
    const corner = grid.has(
      nx + face.uAxis[0] * su + face.vAxis[0] * sv,
      ny + face.uAxis[1] * su + face.vAxis[1] * sv,
      nz + face.uAxis[2] * su + face.vAxis[2] * sv,
    )
      ? 1
      : 0;
    occ = s1 + s2 + corner;
  }

  return 1 - (occ / 3) * aoStrength;
}

/**
 * Compiles a 3D VoxelGrid into an indexed, face-culled cubic BufferGeometry
 * with strictly orthogonal square faces, vertex AO, and material groups.
 */
export function compileVoxelGridToGeometry(
  grid: VoxelGrid,
  options: CompileVoxelOptions = {},
): CompiledVoxelResult {
  const voxelSize = options.voxelSize ?? 0.032;
  const [px, py, pz] = options.pivotVoxel ?? [0, 0, 0];
  const aoStrength = options.aoStrength ?? 0.24;

  const groupsMap = new Map<number, GroupAccumulator>();
  const getAcc = (matGroup: number): GroupAccumulator => {
    let acc = groupsMap.get(matGroup);
    if (!acc) {
      acc = {
        positions: [],
        normals: [],
        colors: [],
        indices: [],
        vertexCount: 0,
        faceCount: 0,
      };
      groupsMap.set(matGroup, acc);
    }
    return acc;
  };

  for (const { x, y, z, cell } of grid.entries()) {
    _tmpColor.setHex(cell.colorHex);
    const acc = getAcc(cell.materialGroup);

    for (let f = 0; f < CUBE_FACES.length; f++) {
      const face = CUBE_FACES[f];
      const nx = x + face.dir[0];
      const ny = y + face.dir[1];
      const nz = z + face.dir[2];

      // Hidden-face culling: skip interior faces shared between adjacent occupied voxels
      if (grid.has(nx, ny, nz)) {
        continue;
      }

      const baseVertex = acc.vertexCount;
      const cornerAo: [number, number, number, number] = [1, 1, 1, 1];

      for (let c = 0; c < 4; c++) {
        const corner = face.corners[c];
        const [su, sv] = face.uvSigns[c];
        const ao = computeCornerAo(grid, x, y, z, face, su, sv, aoStrength);
        cornerAo[c] = ao;

        const wx = (x + corner[0] - px) * voxelSize;
        const wy = (y + corner[1] - py) * voxelSize;
        const wz = (z + corner[2] - pz) * voxelSize;

        acc.positions.push(wx, wy, wz);
        acc.normals.push(face.dir[0], face.dir[1], face.dir[2]);

        const shade = ao * face.faceShade;
        acc.colors.push(
          Math.min(1, _tmpColor.r * shade),
          Math.min(1, _tmpColor.g * shade),
          Math.min(1, _tmpColor.b * shade),
        );
      }

      // Flip diagonal on anisotropic AO to eliminate shading creases across quads
      if (cornerAo[0] + cornerAo[2] > cornerAo[1] + cornerAo[3]) {
        acc.indices.push(
          baseVertex + 0,
          baseVertex + 1,
          baseVertex + 2,
          baseVertex + 0,
          baseVertex + 2,
          baseVertex + 3,
        );
      } else {
        acc.indices.push(
          baseVertex + 1,
          baseVertex + 2,
          baseVertex + 3,
          baseVertex + 1,
          baseVertex + 3,
          baseVertex + 0,
        );
      }

      acc.vertexCount += 4;
      acc.faceCount += 1;
    }
  }

  const sortedGroupIds = Array.from(groupsMap.keys()).sort((a, b) => a - b);
  const allPositions: number[] = [];
  const allNormals: number[] = [];
  const allColors: number[] = [];
  const allIndices: number[] = [];

  const geometry = new THREE.BufferGeometry();
  let vertexOffset = 0;
  let indexOffset = 0;
  let totalFaces = 0;

  for (const matGroupId of sortedGroupIds) {
    const acc = groupsMap.get(matGroupId)!;
    for (let i = 0; i < acc.positions.length; i++) {
      allPositions.push(acc.positions[i]);
      allNormals.push(acc.normals[i]);
      allColors.push(acc.colors[i]);
    }
    for (let i = 0; i < acc.indices.length; i++) {
      allIndices.push(acc.indices[i] + vertexOffset);
    }
    if (acc.indices.length > 0) {
      geometry.addGroup(indexOffset, acc.indices.length, matGroupId);
    }
    vertexOffset += acc.vertexCount;
    indexOffset += acc.indices.length;
    totalFaces += acc.faceCount;
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(allPositions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(allNormals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(allColors, 3));
  geometry.setIndex(allIndices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return {
    geometry,
    stats: {
      voxelCount: grid.size(),
      exposedFaceCount: totalFaces,
      triangleCount: totalFaces * 2,
      bounds: geometry.boundingBox ? geometry.boundingBox.clone() : new THREE.Box3(),
    },
  };
}
