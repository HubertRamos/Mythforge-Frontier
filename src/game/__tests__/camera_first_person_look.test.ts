import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { IsometricCameraController } from '../camera/isometricCamera';

test('IsometricCameraController.rotateFirstPerson orbits horizontally in 3P without tilting 1P pitch', () => {
  const camCtrl = new IsometricCameraController(16 / 9);
  const pos = { x: 0, y: 0, z: 0 };

  camCtrl.updateGameplay(0.016, pos, 0, 0, { fpBlend: 0, effectiveTpDistance: 17 });
  const initialAzimuth = camCtrl.getAzimuthDeg();

  camCtrl.rotateFirstPerson(100, -120);
  for (let i = 0; i < 20; i++) {
    camCtrl.updateGameplay(0.05, pos, 0, 0, { fpBlend: 0, effectiveTpDistance: 17 });
  }

  assert.ok(camCtrl.getAzimuthDeg() < initialAzimuth - 15, 'Horizontal deltaX rotates 3P azimuth');
  assert.ok(Math.abs(camCtrl.getFirstPersonPitchDeg() - 4) < 0.2, 'Vertical deltaY does not alter 1P pitch while in 3P');
});

test('IsometricCameraController.rotateFirstPerson pitches up/down in 1P, clamps safely, and resets on exit to 3P', () => {
  const camCtrl = new IsometricCameraController(16 / 9);
  const pos = { x: 0, y: 0, z: 0 };

  // Enter 1P
  camCtrl.updateGameplay(0.016, pos, 0, 0, { fpBlend: 1, effectiveTpDistance: 17 });
  assert.equal(camCtrl.isFirstPerson(), true);

  // Mouse up (deltaY < 0) looks upward (negative pitch) and clamps at -68 deg
  camCtrl.rotateFirstPerson(0, -600);
  for (let i = 0; i < 20; i++) {
    camCtrl.updateGameplay(0.05, pos, 0, 0, { fpBlend: 1, effectiveTpDistance: 17 });
  }
  assert.ok(camCtrl.getFirstPersonPitchDeg() <= -60 && camCtrl.getFirstPersonPitchDeg() >= -68.1);

  const upDir = new THREE.Vector3();
  camCtrl.camera.getWorldDirection(upDir);
  assert.ok(upDir.y > 0.7, `Looking up in 1P should aim camera +Y: got ${upDir.y}`);

  // Mouse down (deltaY > 0) looks downward (positive pitch) and clamps at +68 deg
  camCtrl.rotateFirstPerson(0, 1400);
  for (let i = 0; i < 20; i++) {
    camCtrl.updateGameplay(0.05, pos, 0, 0, { fpBlend: 1, effectiveTpDistance: 17 });
  }
  assert.ok(camCtrl.getFirstPersonPitchDeg() >= 60 && camCtrl.getFirstPersonPitchDeg() <= 68.1);

  const downDir = new THREE.Vector3();
  camCtrl.camera.getWorldDirection(downDir);
  assert.ok(downDir.y < -0.7, `Looking down in 1P should aim camera -Y: got ${downDir.y}`);

  // Exiting back to 3P restores neutral default 1P pitch (4 deg)
  for (let i = 0; i < 20; i++) {
    camCtrl.updateGameplay(0.05, pos, 0, 0, { fpBlend: 0, effectiveTpDistance: 17 });
  }
  assert.ok(Math.abs(camCtrl.getFirstPersonPitchDeg() - 4) < 0.2);
});
