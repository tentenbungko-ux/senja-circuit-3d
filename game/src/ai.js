// ai.js — rival drivers. Each rival follows the racing line (a wandering lateral
// target on the spline) at its own pace, with rubber-banding that keeps the
// field close: slower when far ahead of the player, faster when far behind.
import { updateCar } from './car.js';

export function makeRival(car, opts) {
  car.cruise = opts.cruise;       // fraction of top speed the rival aims for
  car.linePhase = opts.linePhase; // phase of its lateral wander
  car.lineAmp = opts.lineAmp;     // how far it wanders off the centreline
  car.nerves = opts.nerves;       // how sharply it brakes for corners (0..1)
  return car;
}

// Steer toward a look-ahead point on the racing line, and pick a throttle
// that slows for sharp corners (read from the track curvature ahead).
export function driveRival(car, player, dt, raceTime) {
  const track = car.track;
  const L = track.length;
  // racing line: gentle sine wander, plus a cut toward the inside of corners
  const lineLat = Math.sin(car.s * 0.004 + car.linePhase) * car.lineAmp;
  const targetLat = lineLat;

  // curvature ahead: angle between tangents now and 40 m ahead
  const now = car.s;
  const ahead = (now + 40) % L;
  const wrapIdx = (s) => (((Math.floor(s / L * track.count) % track.count) + track.count) % track.count);
  const t0 = track.tangents[wrapIdx(now)];
  const t1 = track.tangents[wrapIdx(ahead)];
  const turn = Math.acos(Math.max(-1, Math.min(1, t0.dot(t1))));
  const cornerSlow = 1 - Math.min(0.45, turn * 2.2) * car.nerves;

  // rubber-band against the player: keep the gap within roughly one straight
  const gap = player ? player.progress - car.progress : 0; // +ve = rival behind
  let band = 1;
  if (gap > 120) band = 1.08;       // rival far behind: catch up
  else if (gap < -120) band = 0.92; // rival far ahead: let the player close in

  const targetSpeed = car.topSpeed * car.cruise * cornerSlow * band;
  const steer = Math.max(-1, Math.min(1, (targetLat - car.lat) * 0.25));
  const ctrl = {
    throttle: car.speed < targetSpeed ? 1 : 0,
    brake: car.speed > targetSpeed + 4 ? 0.8 : 0,
    steer,
  };
  return updateCar(car, ctrl, dt, raceTime);
}
