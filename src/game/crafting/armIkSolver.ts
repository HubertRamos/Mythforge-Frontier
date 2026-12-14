import * as THREE from 'three';

export const CHARACTER_UPPER_ARM_LEN = 0.3;
export const CHARACTER_FOREARM_HAND_LEN = 0.27;
export const CHARACTER_SHOULDER_X = 0.33;
export const CHARACTER_SHOULDER_Y = 0.47;
export const CHARACTER_HIPS_BASE_Y = 0.9;
export const CHARACTER_SPINE_LOCAL_Y = 0.1;

export interface ArmIkPoseResult {
  shoulderRotX: number;
  shoulderRotY: number;
  shoulderRotZ: number;
  elbowRotX: number;
  clampedDistance: number;
  reachable: boolean;
}

const _uDir = new THREE.Vector3();
const _fDir = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _bendAxis = new THREE.Vector3();
const _inPlanePerp = new THREE.Vector3();
const _elbowPos = new THREE.Vector3();
const _localX = new THREE.Vector3();
const _localY = new THREE.Vector3();
const _localZ = new THREE.Vector3();
const _rotMat = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, 'XYZ');

/**
 * Analytical 2-bone arm IK solver calibrated to `CharacterRig` native joint hierarchy:
 * - Shoulder pivot at `(side * 0.33, 0.47, 0)` in `spine`-local space
 * - Upper arm length = 0.30m along local `-Y` to `elbow`
 * - Forearm + hand length = 0.27m along local `-Y` from `elbow`, bending forward (`+Z`) with negative `elbow.rotation.x`
 */
export function solveTwoBoneArmIkInSpineSpace(
  side: -1 | 1,
  handTargetInSpineSpace: { x: number; y: number; z: number },
  upperArmLen = CHARACTER_UPPER_ARM_LEN,
  forearmLen = CHARACTER_FOREARM_HAND_LEN,
): ArmIkPoseResult {
  const sx = side * CHARACTER_SHOULDER_X;
  const sy = CHARACTER_SHOULDER_Y;
  const sz = 0;

  const dx = handTargetInSpineSpace.x - sx;
  const dy = handTargetInSpineSpace.y - sy;
  const dz = handTargetInSpineSpace.z - sz;
  const rawDist = Math.hypot(dx, dy, dz);

  const minReach = Math.abs(upperArmLen - forearmLen) + 0.045;
  const maxReach = upperArmLen + forearmLen - 0.008;
  const clampedDist = Math.max(minReach, Math.min(maxReach, rawDist));
  const reachable = rawDist <= maxReach + 0.03;

  if (rawDist > 1e-5) {
    _uDir.set(dx / rawDist, dy / rawDist, dz / rawDist);
  } else {
    _uDir.set(0, -1, 0.25).normalize();
  }

  // Pole hint keeps elbow naturally outward, slightly downward and behind wrist so arm never clips torso or bench
  _pole.set(side * 0.72, -0.45, -0.58).normalize();
  _bendAxis.crossVectors(_uDir, _pole);
  if (_bendAxis.lengthSq() < 1e-6) {
    _bendAxis.set(side, 0, 0);
  }
  _bendAxis.normalize();

  // Law of cosines for elbow position in the bend plane
  const cosShoulderOffset = Math.max(
    -1,
    Math.min(
      1,
      (upperArmLen * upperArmLen + clampedDist * clampedDist - forearmLen * forearmLen) /
        (2 * upperArmLen * clampedDist),
    ),
  );
  const sinShoulderOffset = Math.sqrt(Math.max(0, 1 - cosShoulderOffset * cosShoulderOffset));

  // _inPlanePerp points from shoulder-target chord toward the pole (elbow bend direction)
  _inPlanePerp.crossVectors(_bendAxis, _uDir).normalize();
  if (_inPlanePerp.dot(_pole) < 0) {
    _inPlanePerp.negate();
  }

  _elbowPos
    .copy(_uDir)
    .multiplyScalar(upperArmLen * cosShoulderOffset)
    .addScaledVector(_inPlanePerp, upperArmLen * sinShoulderOffset);

  const shoulderToTargetX = _uDir.x * clampedDist;
  const shoulderToTargetY = _uDir.y * clampedDist;
  const shoulderToTargetZ = _uDir.z * clampedDist;

  _fDir.set(
    shoulderToTargetX - _elbowPos.x,
    shoulderToTargetY - _elbowPos.y,
    shoulderToTargetZ - _elbowPos.z,
  );
  if (_fDir.lengthSq() < 1e-6) {
    _fDir.copy(_uDir);
  } else {
    _fDir.normalize();
  }
  _uDir.copy(_elbowPos).normalize();

  // Compute exact flexion angle between upper arm and forearm
  const cosFlex = Math.max(-1, Math.min(1, _uDir.dot(_fDir)));
  const flexAngle = Math.acos(cosFlex); // 0 = straight, PI = folded
  // In CharacterRig, negative elbow.rotation.x swings hand forward (+Z)
  const elbowRotX = -flexAngle;

  // Orthonormal shoulder basis:
  // local -Y = _uDir (upper arm points along -Y)
  // local +X = normalize(cross(-_uDir, _fDir)) so elbow bends around +X via negative rotation.x
  _localY.copy(_uDir).negate();
  _localX.crossVectors(_localY, _fDir);
  if (_localX.lengthSq() < 1e-6) {
    _localX.crossVectors(_localY, _pole);
    if (_localX.lengthSq() < 1e-6) {
      _localX.set(1, 0, 0);
    }
  }
  _localX.normalize();
  _localZ.crossVectors(_localX, _localY).normalize();
  _localX.crossVectors(_localY, _localZ).normalize();

  _rotMat.makeBasis(_localX, _localY, _localZ);
  _euler.setFromRotationMatrix(_rotMat, 'XYZ');

  return {
    shoulderRotX: _euler.x,
    shoulderRotY: _euler.y,
    shoulderRotZ: _euler.z,
    elbowRotX,
    clampedDistance: clampedDist,
    reachable,
  };
}

/**
 * Helper to transform a character-world hand target into `spine`-local space
 * given current character world position, root yaw, hipsY, and spine Euler tilt.
 */
export function worldToSpineLocal(
  worldTarget: { x: number; y: number; z: number },
  charPos: { x: number; y: number; z: number },
  charYaw: number,
  hipsY: number,
  spineRotX: number,
  spineRotY: number,
): { x: number; y: number; z: number } {
  // 1. Offset from character root and un-rotate root yaw around Y
  const rx = worldTarget.x - charPos.x;
  const ry = worldTarget.y - charPos.y - (hipsY + CHARACTER_SPINE_LOCAL_Y);
  const rz = worldTarget.z - charPos.z;

  const cy = Math.cos(-charYaw);
  const sy = Math.sin(-charYaw);
  const rootLocalX = rx * cy + rz * sy;
  const rootLocalZ = -rx * sy + rz * cy;

  // 2. Un-rotate spine (Euler XYZ with Z=0 -> inverse is R_y(-spineRotY) * R_x(-spineRotX))
  // Wait: forward is R_x(rx) * R_y(ry), so inverse is R_y(-ry) * R_x(-rx)
  const cx = Math.cos(-spineRotX);
  const sx = Math.sin(-spineRotX);
  const x1 = rootLocalX;
  const y1 = ry * cx - rootLocalZ * sx;
  const z1 = ry * sx + rootLocalZ * cx;

  const cy2 = Math.cos(-spineRotY);
  const sy2 = Math.sin(-spineRotY);
  return {
    x: x1 * cy2 + z1 * sy2,
    y: y1,
    z: -x1 * sy2 + z1 * cy2,
  };
}

/**
 * Forward kinematics check used both in unit tests and verification to confirm
 * where the solved hand joint lands in `spine`-local space.
 */
export function evaluateArmFkInSpineSpace(
  side: -1 | 1,
  pose: Pick<ArmIkPoseResult, 'shoulderRotX' | 'shoulderRotY' | 'shoulderRotZ' | 'elbowRotX'>,
  upperArmLen = CHARACTER_UPPER_ARM_LEN,
  forearmLen = CHARACTER_FOREARM_HAND_LEN,
): THREE.Vector3 {
  const shEuler = new THREE.Euler(pose.shoulderRotX, pose.shoulderRotY, pose.shoulderRotZ, 'XYZ');
  const shQuat = new THREE.Quaternion().setFromEuler(shEuler);
  const elQuat = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    pose.elbowRotX,
  );

  const upperVec = new THREE.Vector3(0, -upperArmLen, 0).applyQuaternion(shQuat);
  const forearmVec = new THREE.Vector3(0, -forearmLen, 0)
    .applyQuaternion(elQuat)
    .applyQuaternion(shQuat);

  return new THREE.Vector3(side * CHARACTER_SHOULDER_X, CHARACTER_SHOULDER_Y, 0)
    .add(upperVec)
    .add(forearmVec);
}
