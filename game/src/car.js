// car.js — low-poly race cars built from boxes, and arcade spline physics.
// A car drives by arc-length `s` along the track plus a lateral offset; the
// heading follows the track tangent plus a steer/drift angle. This keeps the
// race stable (no physics explosions) while still feeling like driving.
import * as THREE from '../vendor/three.module.min.js';
import { pointAt, ROAD_HALF } from './track.js';

export const TOP_SPEED = 72;      // m/s ≈ 259 km/h
export const ACCEL = 26;          // m/s^2
export const BRAKE = 46;
export const DRAG_K = 0.005;      // quadratic drag: terminal ≈ sqrt(ACCEL / DRAG_K) ≈ 72 m/s
export const MAX_LAT_SPEED = 16;  // m/s sideways

// Build a low-poly car. `body` is the main colour, `accent` the stripe/roof.
export function buildCarMesh(body, accent, number) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: body, roughness: 0.35, metalness: 0.45 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, metalness: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.85 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.15, metalness: 0.7 });

  const main = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.55, 4.3), bodyMat);
  main.position.y = 0.55;
  main.castShadow = true;
  g.add(main);
  // nose taper
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.38, 0.9), bodyMat);
  nose.position.set(0, 0.48, 2.4);
  nose.castShadow = true;
  g.add(nose);
  // cabin + glass
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 1.9), glassMat);
  cabin.position.set(0, 1.05, -0.35);
  cabin.castShadow = true;
  g.add(cabin);
  // racing stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 4.32), accentMat);
  stripe.position.set(0, 0.84, 0);
  g.add(stripe);
  // rear wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.55), accentMat);
  wing.position.set(0, 1.15, -2.05);
  wing.castShadow = true;
  g.add(wing);
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.3), darkMat);
    strut.position.set(side * 0.8, 0.9, -2.05);
    g.add(strut);
  }
  // headlights
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xfff6c0, emissive: 0xffedb0, emissiveIntensity: 0.9 }));
    lamp.position.set(side * 0.65, 0.55, 2.86);
    g.add(lamp);
  }
  // wheels
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.35, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const [wx, wz] of [[-1.0, 1.45], [1.0, 1.45], [-1.0, -1.45], [1.0, -1.45]]) {
    const w = new THREE.Mesh(wheelGeo, darkMat);
    w.position.set(wx, 0.42, wz);
    w.castShadow = true;
    g.add(w);
    wheels.push(w);
  }
  // number plate on the wing
  if (number !== undefined) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#111'; ctx.font = 'bold 40px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(number), 32, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    plate.position.set(0, 1.21, -2.34);
    plate.rotation.y = Math.PI;
    g.add(plate);
  }
  g.userData.wheels = wheels;
  return g;
}

export function makeCar(track, opts) {
  return {
    track,
    mesh: opts.mesh,
    name: opts.name,
    isPlayer: !!opts.isPlayer,
    topSpeed: opts.topSpeed ?? TOP_SPEED,
    accel: opts.accel ?? ACCEL,
    s: opts.s ?? 0,          // arc-length position along the track
    lat: opts.lat ?? 0,      // lateral offset from centreline (left +)
    speed: 0,
    steer: 0,                // -1..1 smoothed steering
    drift: 0,                // visual drift angle
    lap: 1,
    progress: 0,             // unwrapped total distance (for position)
    finished: false,
    finishTime: 0,
    lapTimes: [],
    lapStart: 0,
    offTrack: false,
    wheelSpin: 0,
  };
}

// Place the mesh from s/lat; returns the track frame used.
export function placeCar(car) {
  const f = pointAt(car.track, car.s);
  const px = f.p.x + f.nor.x * car.lat;
  const pz = f.p.z + f.nor.z * car.lat;
  car.mesh.position.set(px, 0, pz);
  const heading = Math.atan2(f.tan.x, f.tan.z) + car.drift;
  car.mesh.rotation.y = heading;
  car.wheelSpin += car.speed * 0.016;
  for (const w of car.mesh.userData.wheels) w.rotation.x = car.wheelSpin;
  // front wheels steer a little
  car.mesh.userData.wheels[0].rotation.z = car.steer * 0.3;
  car.mesh.userData.wheels[1].rotation.z = car.steer * 0.3;
  return f;
}

// Arcade update for one car. `ctrl` = { throttle 0..1, brake 0..1, steer -1..1 }.
// `dt` is seconds. Returns events: { lap: true } when a lap completes.
export function updateCar(car, ctrl, dt, raceTime) {
  const events = {};
  const onRoad = Math.abs(car.lat) < ROAD_HALF + 1.5;
  car.offTrack = !onRoad;
  const grip = onRoad ? 1 : 0.45;
  const maxSpd = car.topSpeed * (onRoad ? 1 : 0.55);

  // longitudinal
  if (ctrl.throttle > 0) car.speed += car.accel * ctrl.throttle * grip * dt;
  if (ctrl.brake > 0) car.speed -= BRAKE * ctrl.brake * dt;
  car.speed -= car.speed * Math.abs(car.speed) * DRAG_K * dt;
  if (car.speed < 0) car.speed = 0;
  if (car.speed > maxSpd) car.speed = Math.max(maxSpd, car.speed - 30 * dt);

  // steering: sharper at low speed, drift angle grows with steer * speed
  const steerTarget = ctrl.steer;
  car.steer += (steerTarget - car.steer) * Math.min(1, dt * 7);
  const steerAuthority = Math.min(1, car.speed / 18);
  const latSpeed = car.steer * MAX_LAT_SPEED * steerAuthority * grip;
  car.lat += latSpeed * dt;
  const maxLat = ROAD_HALF + 7;
  if (car.lat > maxLat) car.lat = maxLat;
  if (car.lat < -maxLat) car.lat = -maxLat;
  const targetDrift = -car.steer * Math.min(0.5, car.speed / 90);
  car.drift += (targetDrift - car.drift) * Math.min(1, dt * 5);

  // fast cornering scrubs speed and pushes the car wide (understeer): holding
  // full throttle through a hairpin runs you onto the gravel, so corners
  // reward braking early.
  const cornerLoad = Math.abs(car.steer) * Math.max(0, car.speed - 40) / 32;
  if (cornerLoad > 0) {
    car.speed -= cornerLoad * 7 * dt;
    car.lat += Math.sign(car.steer) * cornerLoad * 2.4 * dt;
  }

  // advance along the track
  const prevS = car.s;
  car.s += car.speed * dt;
  car.progress += car.speed * dt;

  // lap counting: crossing the start line forward
  const L = car.track.length;
  if (prevS % L > L - 60 && car.s % L < 60 && car.speed > 5) {
    car.lap += 1;
    const lt = raceTime - car.lapStart;
    car.lapTimes.push(lt);
    car.lapStart = raceTime;
    events.lap = true;
  }
  return events;
}
