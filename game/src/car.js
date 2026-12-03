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
// Build a race car that reads as a real car: a sculpted side-profile body,
// a dark glass canopy with a body-colour roof, fender flares, a front
// splitter, grille and lamps, a full-width tail-light strip, a diffuser and
// a wing with endplates, mirrors, skirts and livery. The footprint stays
// ~2.0 m wide x 4.3 m long, so handling and collision do not change.
export function buildCarMesh(body, accent, number) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: body, roughness: 0.28, metalness: 0.55 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.35, metalness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.85 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0d1b26, roughness: 0.08, metalness: 0.9 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.95 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xd6dae0, roughness: 0.25, metalness: 0.9 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff6c0, emissive: 0xffedb0, emissiveIntensity: 1.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xcc0000, emissiveIntensity: 1.1 });

  // --- sculpted body: side profile (length x, height y) extruded across ---
  const prof = new THREE.Shape();
  prof.moveTo(-2.15, 0.30);
  prof.lineTo(2.15, 0.30);
  prof.lineTo(2.15, 0.46);   // nose face
  prof.lineTo(1.35, 0.66);   // hood slope
  prof.lineTo(0.45, 0.80);   // cowl
  prof.lineTo(-0.85, 0.83);  // beltline
  prof.lineTo(-1.70, 0.79);  // rear deck
  prof.lineTo(-2.15, 0.64);  // tail
  prof.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(prof, { depth: 1.9, bevelEnabled: false });
  bodyGeo.translate(0, 0, -0.95);
  bodyGeo.rotateY(-Math.PI / 2); // shape x (length) -> world z (front +z)
  const main = new THREE.Mesh(bodyGeo, bodyMat);
  main.castShadow = true;
  g.add(main);

  // --- glass canopy: windshield slope, flat roof line, rear window slope ---
  const cab = new THREE.Shape();
  cab.moveTo(0.55, 0.80);
  cab.lineTo(-0.05, 1.26);
  cab.lineTo(-0.85, 1.26);
  cab.lineTo(-1.45, 0.82);
  cab.closePath();
  const cabGeo = new THREE.ExtrudeGeometry(cab, { depth: 1.35, bevelEnabled: false });
  cabGeo.translate(0, 0, -0.675);
  cabGeo.rotateY(-Math.PI / 2);
  const cabin = new THREE.Mesh(cabGeo, glassMat);
  cabin.castShadow = true;
  g.add(cabin);
  // body-colour roof plate over the glass
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.05, 0.95), bodyMat);
  roof.position.set(0, 1.28, -0.45);
  g.add(roof);

  // --- fender flares over the wheels ---
  for (const [fx, fz] of [[-0.98, 1.45], [0.98, 1.45], [-0.98, -1.45], [0.98, -1.45]]) {
    const flare = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 1.1), bodyMat);
    flare.position.set(fx, 0.86, fz);
    g.add(flare);
  }
  // --- side skirts ---
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 2.4), darkMat);
    skirt.position.set(side * 0.96, 0.34, 0);
    g.add(skirt);
  }
  // --- side livery stripes (low on the doors) ---
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 2.2), accentMat);
    stripe.position.set(side * 0.96, 0.46, -0.1);
    g.add(stripe);
  }
  // --- hood stripe, laid on the hood slope ---
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 1.05), accentMat);
  hoodStripe.position.set(0, 0.75, 0.9);
  hoodStripe.rotation.x = 0.15;
  g.add(hoodStripe);

  // --- front: splitter, grille, headlights ---
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 0.45), darkMat);
  splitter.position.set(0, 0.30, 2.18);
  g.add(splitter);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 0.06), darkMat);
  grille.position.set(0, 0.52, 2.16);
  g.add(grille);
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.07), lampMat);
    lamp.position.set(side * 0.6, 0.60, 2.15);
    lamp.rotation.y = -side * 0.12;
    g.add(lamp);
  }

  // --- rear: full-width tail-light strip, diffuser with fins ---
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.06), tailMat);
  tail.position.set(0, 0.66, -2.16);
  g.add(tail);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.22, 0.35), darkMat);
  diffuser.position.set(0, 0.34, -2.08);
  g.add(diffuser);
  for (const fx of [-0.5, 0, 0.5]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.3), darkMat);
    fin.position.set(fx, 0.34, -2.12);
    g.add(fin);
  }

  // --- rear wing with endplates and struts ---
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.07, 0.5), accentMat);
  wing.position.set(0, 1.14, -2.02);
  wing.castShadow = true;
  g.add(wing);
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.55), darkMat);
    plate.position.set(side * 1.08, 0.98, -2.02);
    g.add(plate);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.4, 0.28), darkMat);
    strut.position.set(side * 0.8, 0.92, -2.02);
    g.add(strut);
  }

  // --- mirrors on stalks ---
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.04), darkMat);
    stalk.position.set(side * 1.0, 1.02, 0.5);
    g.add(stalk);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.22), darkMat);
    mirror.position.set(side * 1.09, 1.04, 0.5);
    g.add(mirror);
  }

  // --- wheels: dark tyres with light metal hubs (hubs spin with the tyre) ---
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.36, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.40, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const capGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.44, 8);
  capGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const [wx, wz] of [[-1.0, 1.45], [1.0, 1.45], [-1.0, -1.45], [1.0, -1.45]]) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(wx, 0.42, wz);
    w.castShadow = true;
    const hub = new THREE.Mesh(hubGeo, hubMat);
    w.add(hub);
    const cap = new THREE.Mesh(capGeo, darkMat);
    w.add(cap);
    g.add(w);
    wheels.push(w);
  }

  // --- number plates: wing rear + both doors ---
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
    const plateMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const wingPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), plateMat);
    wingPlate.position.set(0, 1.21, -2.34);
    wingPlate.rotation.y = Math.PI;
    g.add(wingPlate);
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), plateMat);
      door.position.set(side * 0.97, 0.62, -0.35);
      door.rotation.y = side * Math.PI / 2;
      g.add(door);
    }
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
