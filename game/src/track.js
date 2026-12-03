// track.js — Senja Circuit: a closed coastal loop, sampled as a spline.
// The road is a ribbon built along a closed Catmull-Rom curve; cars drive by
// arc-length `s` along the curve plus a lateral offset, which keeps the race
// robust and makes lap counting exact.
import * as THREE from '../vendor/three.module.min.js';

export const ROAD_HALF = 8;          // half width of the drivable asphalt
export const TRACK_SAMPLES = 720;    // samples around the loop
const SCALE = 0.75;                  // shrink the hand-drawn layout to race size

// Control points (x, z) of the loop, drawn clockwise from the start straight:
// a long main straight south, a sweeping Turn 1 at the east end, a flowing
// north side, S-curves across the middle, a single hairpin at the north-west,
// then a flowing west side and one sweeping final corner back onto the
// straight. Every non-adjacent pair of segments stays far apart — the loop
// never pinches or nearly touches itself, so it reads as a real circuit.
const RAW_POINTS = [
  [-360, 210], [-140, 210], [120, 210], [300, 190], [420, 120],
  [460, 10], [420, -90], [320, -140], [220, -100], [140, -170],
  [40, -200], [-80, -230], [-200, -210], [-280, -130], [-330, -20],
  [-360, 90], [-380, 170],
];

export function makeCurve() {
  const pts = RAW_POINTS.map(([x, z]) => new THREE.Vector3(x * SCALE, 0, z * SCALE));
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
}

// Sample the curve into evenly spaced arc-length points with tangents,
// normals and cumulative distance. Returned arrays are all length N.
export function sampleTrack(curve, n = TRACK_SAMPLES) {
  const pts = curve.getSpacedPoints(n); // n+1 points, last == first
  pts.pop();
  const tangents = [];
  const normals = [];
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const t = new THREE.Vector3().subVectors(b, a);
    const len = t.length();
    t.normalize();
    tangents.push(t);
    // left normal in the XZ plane
    normals.push(new THREE.Vector3(-t.z, 0, t.x));
    cum.push(cum[i] + len);
  }
  const length = cum[n];
  return { pts, tangents, normals, cum, length, count: n };
}

export function pointAt(track, s) {
  const { pts, tangents, normals, cum, length, count } = track;
  s = ((s % length) + length) % length;
  // binary search for the segment containing s
  let lo = 0, hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid - 1;
  }
  const i = lo;
  const segLen = cum[i + 1] - cum[i];
  const f = segLen > 0 ? (s - cum[i]) / segLen : 0;
  const p = new THREE.Vector3().lerpVectors(pts[i], pts[(i + 1) % count], f);
  const tan = tangents[i].clone();
  const nor = normals[i].clone();
  return { p, tan, nor };
}

// Nearest sample index to a world position (coarse full scan; 720 checks/frame/car is cheap).
export function nearestIndex(track, x, z) {
  let best = 0, bestD = Infinity;
  const { pts, count } = track;
  for (let i = 0; i < count; i++) {
    const dx = pts[i].x - x, dz = pts[i].z - z;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// Signed progress of a car: given its previous s and current position, return
// the new s. Uses the nearest sample, unwrapped so laps count forward only.
export function advanceS(track, prevS, x, z) {
  const { cum, length, count } = track;
  const idx = nearestIndex(track, x, z);
  let s = cum[idx];
  // unwrap near the wrap point: pick the representative closest to prevS
  while (s - prevS > length / 2) s -= length;
  while (prevS - s > length / 2) s += length;
  // guard against teleport jumps (a bad nearest match mid-corner): clamp step
  const step = s - prevS;
  if (step > 40) s = prevS + 40;
  if (step < -40) s = prevS - 40;
  return s;
}

function ribbonGeometry(track, halfWidth, y, vRepeat) {
  const { pts, normals, count } = track;
  const pos = new Float32Array(count * 2 * 3);
  const uv = new Float32Array(count * 2 * 2);
  const idx = [];
  for (let i = 0; i < count; i++) {
    const n = normals[i], p = pts[i];
    pos.set([p.x - n.x * halfWidth, y, p.z - n.z * halfWidth], i * 6);
    pos.set([p.x + n.x * halfWidth, y, p.z + n.z * halfWidth], i * 6 + 3);
    uv.set([0, i / vRepeat], i * 4);
    uv.set([1, i / vRepeat], i * 4 + 2);
  }
  for (let i = 0; i < count; i++) {
    const a = i * 2, b = ((i + 1) % count) * 2;
    // wound so the front face points UP (toward the sky/camera)
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Canvas texture: asphalt with faint tyre wear + edge lines.
function asphaltTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#33333a'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${20 + Math.random() * 40 | 0},${20 + Math.random() * 40 | 0},${25 + Math.random() * 40 | 0},0.5)`;
    g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  // darker wheel-wear bands
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(28, 0, 18, 128); g.fillRect(82, 0, 18, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 90);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function sunsetSkyTexture() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1d1440');
  grad.addColorStop(0.35, '#5b2a63');
  grad.addColorStop(0.55, '#c65a3c');
  grad.addColorStop(0.72, '#ff9a3d');
  grad.addColorStop(0.85, '#ffc46b');
  grad.addColorStop(1.0, '#ffe6a8');
  g.fillStyle = grad; g.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildTrackMeshes(scene, track) {
  const group = new THREE.Group();
  const { pts, normals, count } = track;

  // --- asphalt ribbon ---
  const road = new THREE.Mesh(
    ribbonGeometry(track, ROAD_HALF, 0.02, 90),
    new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.95, metalness: 0 }),
  );
  road.receiveShadow = true;
  group.add(road);

  // --- centre dashed line: small pale dashes as one instanced mesh ---
  const dashGeo = new THREE.BoxGeometry(0.35, 0.06, 3.2);
  const dashMat = new THREE.MeshStandardMaterial({ color: 0xf5d76e, roughness: 0.8 });
  const dashCount = Math.floor(count / 4);
  const dashes = new THREE.InstancedMesh(dashGeo, dashMat, dashCount);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < dashCount; i++) {
    const k = (i * 4) % count;
    const p = pts[k];
    const t = track.tangents[k];
    q.setFromAxisAngle(up, Math.atan2(t.x, t.z));
    m4.compose(new THREE.Vector3(p.x, 0.06, p.z), q, new THREE.Vector3(1, 1, 1));
    dashes.setMatrixAt(i, m4);
  }
  group.add(dashes);

  // --- red/white curbs along both edges ---
  const curbGeo = new THREE.BoxGeometry(1.1, 0.35, 2.6);
  const curbRed = new THREE.MeshStandardMaterial({ color: 0xd8322a, roughness: 0.85 });
  const curbWhite = new THREE.MeshStandardMaterial({ color: 0xf2ede2, roughness: 0.85 });
  const curbStep = 3;
  const curbTotal = Math.floor(count / curbStep) * 2;
  const curbsR = new THREE.InstancedMesh(curbGeo, curbRed, Math.ceil(curbTotal / 2));
  const curbsW = new THREE.InstancedMesh(curbGeo, curbWhite, Math.floor(curbTotal / 2));
  let ri = 0, wi = 0;
  for (let i = 0; i < count; i += curbStep) {
    for (const side of [-1, 1]) {
      const n = normals[i], p = pts[i];
      const t = track.tangents[i];
      q.setFromAxisAngle(up, Math.atan2(t.x, t.z));
      const v = new THREE.Vector3(p.x + n.x * side * (ROAD_HALF + 0.55), 0.18, p.z + n.z * side * (ROAD_HALF + 0.55));
      m4.compose(v, q, new THREE.Vector3(1, 1, 1));
      if ((i / curbStep + (side + 1) / 2) % 2 === 0) curbsR.setMatrixAt(ri++, m4);
      else curbsW.setMatrixAt(wi++, m4);
    }
  }
  curbsR.count = ri; curbsW.count = wi;
  group.add(curbsR, curbsW);

  // --- low barrier walls outside the curbs (white ribbon walls) ---
  for (const side of [-1, 1]) {
    const wallGeo = ribbonGeometry(track, ROAD_HALF + 2.2, 0, 90);
    // turn the flat ribbon into a vertical wall by rebuilding positions
    const posA = wallGeo.attributes.position;
    const wallPos = new Float32Array(count * 2 * 3);
    for (let i = 0; i < count; i++) {
      const n = normals[i], p = pts[i];
      const bx = p.x + n.x * side * (ROAD_HALF + 2.2);
      const bz = p.z + n.z * side * (ROAD_HALF + 2.2);
      wallPos.set([bx, 0, bz], i * 6);
      wallPos.set([bx, 1.1, bz], i * 6 + 3);
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(wallPos, 3));
    const widx = [];
    for (let i = 0; i < count; i++) {
      const a = i * 2, b = ((i + 1) % count) * 2;
      if (side === 1) widx.push(a, a + 1, b, b, a + 1, b + 1);
      else widx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    wg.setIndex(widx);
    wg.computeVertexNormals();
    const wall = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.9, side: THREE.DoubleSide }));
    group.add(wall);
  }

  // --- start/finish gantry + checkered line ---
  const start = pointAt(track, 0);
  const checker = (() => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#fff';
      g.fillRect(x * 8, y * 8, 8, 8);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(4, 1); // square checks on the start-line plane
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_HALF * 2, 4),
    new THREE.MeshStandardMaterial({ map: checker, roughness: 0.9 }),
  );
  line.rotation.x = -Math.PI / 2;
  line.rotation.z = -Math.atan2(start.tan.x, start.tan.z);
  line.position.set(start.p.x, 0.05, start.p.z);
  group.add(line);
  // gantry posts + banner
  const postGeo = new THREE.BoxGeometry(0.6, 5.5, 0.6);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.6, metalness: 0.4 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(
      start.p.x + start.nor.x * side * (ROAD_HALF + 1.2), 2.75,
      start.p.z + start.nor.z * side * (ROAD_HALF + 1.2),
    );
    group.add(post);
  }
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(ROAD_HALF * 2 + 2.4, 1.1, 0.4),
    new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.7 }),
  );
  banner.position.set(start.p.x, 5.4, start.p.z);
  banner.rotation.y = Math.atan2(start.tan.x, start.tan.z);
  group.add(banner);

  scene.add(group);
  return group;
}

export function buildEnvironment(scene) {
  // --- sunset sky dome ---
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1400, 24, 16),
    new THREE.MeshBasicMaterial({ map: sunsetSkyTexture(), side: THREE.BackSide, fog: false }),
  );
  scene.add(sky);

  // --- low sun disc + glow ---
  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(55, 32),
    new THREE.MeshBasicMaterial({ color: 0xffdf8a, fog: false }),
  );
  sun.position.set(-900, 150, -1050);
  sun.lookAt(0, 60, 0);
  scene.add(sun);
  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(130, 32),
    new THREE.MeshBasicMaterial({ color: 0xff9a3d, transparent: true, opacity: 0.28, fog: false }),
  );
  glow.position.set(-905, 148, -1055);
  glow.lookAt(0, 60, 0);
  scene.add(glow);

  // --- sand ground ---
  const sand = new THREE.Mesh(
    new THREE.PlaneGeometry(2400, 1800),
    new THREE.MeshStandardMaterial({ color: 0xd9a86c, roughness: 1 }),
  );
  sand.rotation.x = -Math.PI / 2;
  sand.position.y = -0.15;
  sand.receiveShadow = true;
  scene.add(sand);

  // --- sea plane to the east ---
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 1800),
    new THREE.MeshStandardMaterial({ color: 0x2a6f8f, roughness: 0.35, metalness: 0.25 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(750, -0.4, 0);
  scene.add(sea);
  // wet sand strip between beach and sea
  const wet = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 1800),
    new THREE.MeshStandardMaterial({ color: 0xc08a52, roughness: 0.6 }),
  );
  wet.rotation.x = -Math.PI / 2;
  wet.position.set(290, -0.1, 0);
  scene.add(wet);

  // --- palm trees (instanced trunks + fronds) ---
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.6, 9, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 1 });
  const frondGeo = new THREE.ConeGeometry(2.6, 5.5, 5);
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x3f8f3a, roughness: 1 });
  const treeSpots = [];
  let seed = 1234567;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 260 + rnd() * 420;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r * 0.8;
    if (x > 250) continue; // keep the sea side open
    treeSpots.push([x, z]);
  }
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  const fronds = new THREE.InstancedMesh(frondGeo, frondMat, treeSpots.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  treeSpots.forEach(([x, z], i) => {
    const lean = (rnd() - 0.5) * 0.25;
    q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), lean);
    m4.compose(new THREE.Vector3(x, 4.4, z), q, new THREE.Vector3(1, 1, 1));
    trunks.setMatrixAt(i, m4);
    m4.compose(new THREE.Vector3(x, 10.2, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    fronds.setMatrixAt(i, m4);
  });
  scene.add(trunks, fronds);

  // --- beach umbrellas near the sea ---
  const umbPoleGeo = new THREE.CylinderGeometry(0.12, 0.12, 3.4, 6);
  const umbMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.9 });
  const umbTopGeo = new THREE.ConeGeometry(2.6, 1.1, 8);
  const umbColors = [0xff6b5e, 0x4ecdc4, 0xffd23f, 0x9b59d0];
  for (let i = 0; i < 8; i++) {
    const x = 265 + (i % 2) * 18;
    const z = -320 + i * 90;
    const pole = new THREE.Mesh(umbPoleGeo, umbMat);
    pole.position.set(x, 1.7, z);
    scene.add(pole);
    const top = new THREE.Mesh(umbTopGeo, new THREE.MeshStandardMaterial({ color: umbColors[i % 4], roughness: 0.85 }));
    top.position.set(x, 3.8, z);
    scene.add(top);
  }

  // --- scattered rocks / bushes ---
  const rockGeo = new THREE.IcosahedronGeometry(1.6, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 1 });
  const bushGeo = new THREE.IcosahedronGeometry(1.4, 0);
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x4a7a3a, roughness: 1 });
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 300 + rnd() * 380;
    const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.8;
    if (x > 240) continue;
    const mesh = new THREE.Mesh(i % 2 ? rockGeo : bushGeo, i % 2 ? rockMat : bushMat);
    const s = 0.7 + rnd() * 1.6;
    mesh.scale.set(s, s * 0.7, s);
    mesh.position.set(x, 0.4, z);
    scene.add(mesh);
  }
}
