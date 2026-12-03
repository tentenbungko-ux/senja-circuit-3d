// chase camera: sits behind the player car, smooths its motion,
// widens the field of view as speed rises, and can orbit the track for the
// title screen. Smoothing is exponential in real frame time, so the camera
// stays glued to the car at 60 fps and at 1 fps alike.
import * as THREE from '../vendor/three.module.min.js';

// frame-rate-independent smoothing factor: 1 - exp(-rate * dt)
const smooth = (rate, dt) => 1 - Math.exp(-rate * dt);

export function makeChaseCamera() {
  const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 3000);
  cam.position.set(0, 20, -60);
  return {
    cam,
    mode: 'chase', // 'chase' | 'orbit' | 'far'
    pos: new THREE.Vector3(0, 20, -60),
    look: new THREE.Vector3(0, 0, 0),
    orbitAngle: 0,
  };
}

export function updateCamera(chase, car, track, dt, time) {
  const cam = chase.cam;
  if (chase.mode === 'orbit') {
    chase.orbitAngle += dt * 0.05;
    const r = 420;
    const cx = Math.cos(chase.orbitAngle) * r;
    const cz = Math.sin(chase.orbitAngle) * r * 0.75;
    chase.pos.lerp(new THREE.Vector3(cx, 150, cz), smooth(1.5, dt));
    chase.look.lerp(new THREE.Vector3(0, 0, 0), smooth(2, dt));
    cam.position.copy(chase.pos);
    cam.lookAt(chase.look);
    cam.fov += (58 - cam.fov) * smooth(2, dt);
    cam.updateProjectionMatrix();
    return;
  }

  // chase: behind the car, above it, looking ahead down the road
  const heading = car.mesh.rotation.y;
  const back = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading));
  const carPos = car.mesh.position;
  const wantPos = new THREE.Vector3(
    carPos.x + back.x * 10.2,
    4.1 + car.speed * 0.012,
    carPos.z + back.z * 10.2,
  );
  const wantLook = new THREE.Vector3(
    carPos.x - back.x * 14,
    1.4,
    carPos.z - back.z * 14,
  );
  const snap = chase.mode === 'far' ? 1 : smooth(5.5, dt);
  chase.pos.lerp(wantPos, snap);
  chase.look.lerp(wantLook, smooth(7, dt));
  cam.position.copy(chase.pos);
  cam.lookAt(chase.look);
  // speed FOV kick: 62 at rest, up to 76 flat out
  const targetFov = 62 + Math.min(14, car.speed * 0.19);
  cam.fov += (targetFov - cam.fov) * smooth(3, dt);
  cam.updateProjectionMatrix();
}
