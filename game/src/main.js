// main.js — Senja Circuit 3D: game states, loop and wiring.
// title -> countdown -> racing (3 laps) -> results -> restart.
import * as THREE from '../vendor/three.module.min.js';
import { makeCurve, sampleTrack, buildTrackMeshes, buildEnvironment, pointAt } from './track.js';
import { buildCarMesh, makeCar, placeCar, updateCar } from './car.js';
import { makeRival, driveRival } from './ai.js';
import { makeChaseCamera, updateCamera } from './camera.js';
import { makeRenderer, makeScene, followShadows } from './render.js';
import { makeFx } from './fx.js';
import { makeHud } from './hud.js';
import { makeInput } from './input.js';
import { makeAudio } from './audio.js';

const TOTAL_LAPS = 3;

const curve = makeCurve();
const track = sampleTrack(curve);
const { scene, sun } = makeScene();
buildEnvironment(scene, track);
buildTrackMeshes(scene, track);
const renderer = makeRenderer(document.getElementById('app'));
const chase = makeChaseCamera();
const fx = makeFx(scene);
const hud = makeHud(track);
const audio = makeAudio();

// --- cars ---
const RIVALS = [
  { name: 'Kirana', body: 0x14b8a6, accent: 0xe8fff4, cruise: 0.94, lineAmp: 3.5, nerves: 0.7, num: 2 },
  { name: 'Bimo', body: 0x7c3aed, accent: 0xf3e8ff, cruise: 0.90, lineAmp: 4.5, nerves: 0.55, num: 3 },
  { name: 'Sinta', body: 0xfacc15, accent: 0x1f2937, cruise: 0.97, lineAmp: 2.5, nerves: 0.85, num: 4 },
];
const player = makeCar(track, {
  mesh: buildCarMesh(0xff5533, 0xffffff, 1),
  name: 'You', isPlayer: true, topSpeed: 72, accel: 27, s: -32, lat: 0,
});
scene.add(player.mesh);
const rivals = RIVALS.map((r, i) => {
  const car = makeCar(track, {
    mesh: buildCarMesh(r.body, r.accent, r.num),
    name: r.name, topSpeed: 70, accel: 25,
    s: -6 - i * 8, lat: i % 2 === 0 ? -4.5 : 4.5,
  });
  scene.add(car.mesh);
  return makeRival(car, { cruise: r.cruise, linePhase: i * 2.1, lineAmp: r.lineAmp, nerves: r.nerves });
});
const cars = [player, ...rivals];

// --- state ---
let phase = 'title'; // title | countdown | racing | finished
let raceTime = 0;
let countdownT = 0;
let lastLight = 0;
let lastTs = performance.now();
let muted = false;
let autoDrive = false; // debug: steer the player along the racing line
let fastSteps = 1;     // debug: physics steps per rendered frame (headless tests)

function resetRace() {
  player.s = -32; player.lat = 0; player.speed = 0; player.lap = 1;
  player.progress = player.s; player.finished = false; player.finishTime = 0;
  player.lapTimes = []; player.lapStart = 0; player.drift = 0; player.steer = 0;
  rivals.forEach((c, i) => {
    c.s = -6 - i * 8; c.lat = i % 2 === 0 ? -4.5 : 4.5;
    c.speed = 0; c.lap = 1; c.progress = c.s; c.finished = false;
    c.finishTime = 0; c.lapTimes = []; c.lapStart = 0; c.drift = 0; c.steer = 0;
  });
  for (const c of cars) placeCar(c);
  raceTime = 0;
}

function startCountdown() {
  resetRace();
  phase = 'countdown';
  countdownT = 0;
  lastLight = 0;
  hud.showRace();
  hud.setLights(0);
  audio.unlock();
  chase.mode = 'chase';
}

function finishRace() {
  phase = 'finished';
  player.finishTime = raceTime;
  for (const c of rivals) if (!c.finished) { c.finished = true; c.finishTime = raceTime; }
  hud.showResults(player, cars);
  hud.hideLights();
  audio.fanfare();
}

const input = makeInput({
  onConfirm() {
    if (phase === 'title') startCountdown();
  },
  onRestart() {
    if (phase === 'finished') { hud.showTitle(); phase = 'title'; chase.mode = 'orbit'; }
    else if (phase === 'racing' || phase === 'countdown') startCountdown();
  },
  onCamera() {
    chase.mode = chase.mode === 'chase' ? 'far' : 'chase';
  },
  onMute() {
    muted = !muted;
    audio.setMuted(muted);
    hud.els.muteBtn.textContent = muted ? 'Sound: OFF' : 'Sound: ON';
  },
});
hud.els.muteBtn.addEventListener('click', () => {
  muted = !muted;
  audio.setMuted(muted);
  hud.els.muteBtn.textContent = muted ? 'Sound: OFF' : 'Sound: ON';
});

function playerControl() {
  if (autoDrive) {
    // debug autopilot: chase the racing line at full pace
    const targetLat = Math.sin(player.s * 0.004 + 0.7) * 3;
    return {
      throttle: 1,
      brake: 0,
      steer: Math.max(-1, Math.min(1, (targetLat - player.lat) * 0.3)),
    };
  }
  return input;
}

function step(dt) {
  if (phase === 'title') {
    return;
  }
  if (phase === 'countdown') {
    countdownT += dt;
    const light = Math.min(3, Math.floor(countdownT / 0.7) + 1);
    if (light !== lastLight && light <= 3) {
      hud.setLights(light);
      audio.beep(false);
      lastLight = light;
    }
    if (countdownT >= 2.1) {
      phase = 'racing';
      hud.setLights(-1);
      hud.flashBanner('GO!');
      audio.beep(true);
      setTimeout(() => hud.hideLights(), 700);
    }
    return;
  }
  if (phase === 'finished') {
    return;
  }

  // racing
  raceTime += dt;
  const ev = updateCar(player, playerControl(), dt, raceTime);
  if (ev.lap) {
    if (player.lap > TOTAL_LAPS) {
      player.finished = true;
      finishRace();
    } else {
      hud.flashBanner(`LAP ${player.lap}/${TOTAL_LAPS}`);
      audio.lapChime();
    }
  }
  for (const r of rivals) {
    if (r.finished) continue;
    const rev = driveRival(r, player, dt, raceTime);
    if (rev.lap && r.lap > TOTAL_LAPS) { r.finished = true; r.finishTime = raceTime; }
  }
  // player finish also ends the race even if rivals are behind
  if (player.finished && phase === 'racing') finishRace();

  // effects: drift sparks + skid marks when steering hard at speed
  const drifting = Math.abs(player.steer) > 0.55 && player.speed > 25 && !player.offTrack;
  if (drifting) {
    const back = player.mesh.position.clone();
    const heading = player.mesh.rotation.y;
    const bx = back.x - Math.sin(heading) * 1.8;
    const bz = back.z - Math.cos(heading) * 1.8;
    fx.burst(bx, 0.4, bz, 2);
    if (Math.random() < 0.5) fx.addSkid(bx, bz, heading);
  }
  if (player.offTrack && player.speed > 8 && Math.random() < 0.4) {
    fx.burst(player.mesh.position.x, 0.4, player.mesh.position.z, 1);
  }

  for (const c of cars) placeCar(c);
  followShadows(sun, player.mesh.position.x, player.mesh.position.z);
  hud.update(player, cars, raceTime, TOTAL_LAPS);
  const kmh = Math.abs(player.speed) * 3.6;
  audio.update(kmh, drifting, true);
  fx.update(dt);
}

function loop(ts) {
  requestAnimationFrame(loop);
  // real frame time (for the camera, which must stay glued to a fast car
  // even when software rendering only manages a few frames per second)
  const frameDt = Math.min(((ts - lastTs) / 1000) || 0.016, 0.5);
  lastTs = ts;
  let dt = frameDt;
  if (dt > 0.05) dt = 0.05; // clamp hitches (slow software rendering)
  if (dt <= 0) return;
  for (let k = 0; k < fastSteps; k++) step(dt);
  updateCamera(chase, player, track, frameDt, raceTime);
  renderer.render(scene, chase.cam);
}

// initial placement + title orbit
resetRace();
chase.mode = 'orbit';
hud.showTitle();
requestAnimationFrame(loop);

// Debug/test hook (also used by the screenshot driver): read state, toggle
// autopilot, or move the player near the finish for a finish-line shot.
window.__senja = {
  get state() {
    return {
      phase, raceTime,
      lap: player.lap, speed: player.speed,
      pos: 1 + rivals.filter((c) => c.progress > player.progress).length,
      s: player.s, lat: player.lat,
    };
  },
  get player() { return player; },
  get rivals() { return rivals; },
  get track() { return track; },
  // camera world position (for test diagnostics)
  get camPos() { return [chase.cam.position.x, chase.cam.position.y, chase.cam.position.z]; },
  set auto(v) { autoDrive = !!v; },
  set fast(v) { fastSteps = Math.max(1, Math.min(8, v | 0)); },
  start() { if (phase === 'title') startCountdown(); },
  teleportLap3() {
    player.lap = 3;
    player.s = track.length - 120;
    player.lat = 0;
    player.speed = 55;
    player.progress = track.length * 2 + (track.length - 120);
    // lap 3 is staged to last ~25 s (the player only drives its final 120 m),
    // so the recorded lap times stay coherent with the race clock
    player.lapStart = raceTime - 23;
    player.lapTimes = [24.8, 25.5];
    for (const r of rivals) { r.lap = 3; r.progress = player.progress - 40 - Math.random() * 60; }
    placeCar(player);
    for (const r of rivals) placeCar(r);
  },
  // test hook: set the race clock (so a staged finish shows coherent times)
  set clock(v) { raceTime = v; },
};
