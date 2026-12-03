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

// --- scene-placement sanity helpers (exported so they can be unit-checked) ---
// A tree/bush only belongs where it can never read as "in the middle of the
// circuit": OUTSIDE the closed loop AND at least `minDist` from the road
// centreline. The old radial scatter put palms 7 m from the asphalt and
// even inside the loop, which is exactly what the audit caught.
export function distToCentreline(track, x, z) {
  const i = nearestIndex(track, x, z);
  const dx = track.pts[i].x - x, dz = track.pts[i].z - z;
  return Math.hypot(dx, dz);
}

export function insideLoop(track, x, z) {
  const { pts, count } = track;
  let inside = false;
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const xi = pts[i].x, zi = pts[i].z, xj = pts[j].x, zj = pts[j].z;
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}

export function legalTreeSpot(track, x, z, minDist = 50) {
  return !insideLoop(track, x, z) && distToCentreline(track, x, z) >= minDist;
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
      wallPos.set([bx, -0.2, bz], i * 6); // base sunk into the sand: no floating wall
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
  const lineGeo = new THREE.PlaneGeometry(ROAD_HALF * 2, 4);
  lineGeo.rotateX(-Math.PI / 2); // bake the flat orientation into the geometry
  const line = new THREE.Mesh(
    lineGeo,
    new THREE.MeshStandardMaterial({ map: checker, roughness: 0.9 }),
  );
  // Yaw so the strip's long edge is exactly perpendicular to the road:
  // after the baked rotateX, local +X is the strip width, and rotation.y
  // maps +X to (cos, 0, -sin), which must equal the road normal (-tz, 0, tx).
  // (The old Euler rotation.x + rotation.z skewed the line by 58 deg.)
  line.rotation.y = Math.atan2(-start.tan.x, -start.tan.z);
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
  // "SENJA CIRCUIT" lettering on both faces of the banner
  const bannerTex = (() => {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 1024, 96);
    g.fillStyle = '#1a0d00'; g.font = 'bold 58px sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('SENJA CIRCUIT', 512, 52);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.7 });
  for (const side of [1, -1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2 + 2.4, 1.1), bannerMat);
    face.position.set(
      start.p.x + start.tan.x * side * 0.21, 5.4,
      start.p.z + start.tan.z * side * 0.21,
    );
    face.rotation.y = Math.atan2(start.tan.x * side, start.tan.z * side);
    group.add(face);
  }

  scene.add(group);
  return group;
}

export function buildEnvironment(scene, track) {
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
  // (no wet-sand strip: the old one ran north-south straight through the
  // infield and overlapped the road edge on the east side)

  // --- palm trees: small clusters FAR outside the circuit only ---
  // Cluster centres are rejection-sampled against the track geometry
  // (outside the loop, >= 70 m from the centreline), then each tree is
  // validated again (>= 50 m, i.e. 42 m clear of the asphalt edge).
  // No tree can ever stand in the infield or beside the road again.
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.6, 9, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 1 });
  const frondGeo = new THREE.ConeGeometry(2.6, 5.5, 5);
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x3f8f3a, roughness: 1 });
  const treeSpots = [];
  let seed = 1234567;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const clusterCentres = [];
  let guard = 0;
  while (clusterCentres.length < 9 && guard++ < 500) {
    const a = rnd() * Math.PI * 2;
    const r = 430 + rnd() * 280;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r * 0.8;
    if (cx > 250) continue; // keep the sea side open
    if (legalTreeSpot(track, cx, cz, 70)) clusterCentres.push([cx, cz]);
  }
  for (const [cx, cz] of clusterCentres) {
    const n = 4 + Math.floor(rnd() * 4); // 4-7 trees per cluster
    for (let k = 0; k < n; k++) {
      const x = cx + (rnd() - 0.5) * 36;
      const z = cz + (rnd() - 0.5) * 36;
      if (x > 250) continue;
      if (legalTreeSpot(track, x, z, 50)) treeSpots.push([x, z]);
    }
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

  // (no beach umbrellas: the old ones stood in the infield, one 11.6 m from
  // the asphalt — umbrellas do not belong inside a racetrack)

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
    if (!legalTreeSpot(track, x, z, 40)) continue; // outside the loop, clear of the road
    const mesh = new THREE.Mesh(i % 2 ? rockGeo : bushGeo, i % 2 ? rockMat : bushMat);
    const s = 0.7 + rnd() * 1.6;
    mesh.scale.set(s, s * 0.7, s);
    mesh.position.set(x, 0.4, z);
    scene.add(mesh);
  }

  // --- distant hills: dark silhouettes ringing the horizon (not over the sea) ---
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x4a2f4d, roughness: 1 });
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * (0.15 + i * 0.085) + (rnd() - 0.5) * 0.12;
    const r = 1000 + rnd() * 160;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r * 0.8;
    if (x > 300) continue;
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), hillMat);
    hill.scale.set(200 + rnd() * 130, 34 + rnd() * 26, 150 + rnd() * 90);
    hill.position.set(x, -6, z);
    scene.add(hill);
  }

  // --- clouds: soft pink flats high in the sky ---
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffd9c0, transparent: true, opacity: 0.42, fog: false });
  for (let i = 0; i < 8; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 420 + rnd() * 520;
    const cloud = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), cloudMat);
    cloud.scale.set(70 + rnd() * 60, 13 + rnd() * 9, 34 + rnd() * 20);
    cloud.position.set(Math.cos(a) * r, 260 + rnd() * 120, Math.sin(a) * r * 0.8);
    scene.add(cloud);
  }

  // --- main-straight grandstand (south side, outside the loop) + crowd ---
  // The straight runs along x at z ≈ +157; the loop interior is to the north,
  // so the grandstand sits further south, facing the track. Built like a
  // real stand: a solid base plinth, stepped seating rows that abut with no
  // gaps, solid end walls, and a roof carried on columns at the FRONT and
  // the back with a fascia board — never a floating slab.
  const gsMat = new THREE.MeshStandardMaterial({ color: 0xcfc8b8, roughness: 0.9 });
  const gsDark = new THREE.MeshStandardMaterial({ color: 0x8a8578, roughness: 0.9 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x333338, roughness: 0.6, metalness: 0.4 });
  const GS_X = -60, GS_W = 200, GS_Z0 = 172, ROWS = 10;
  // solid base plinth under the whole stand (nothing floats)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(GS_W, 1.0, 26), gsDark);
  plinth.position.set(GS_X, 0.5, 183);
  scene.add(plinth);
  // stepped seating: each row 1.0 m higher and 2.4 m further back than the last
  for (let i = 0; i < ROWS; i++) {
    const row = new THREE.Mesh(new THREE.BoxGeometry(GS_W, 1.1, 2.4), i % 2 ? gsDark : gsMat);
    row.position.set(GS_X, 0.55 + i * 1.0, GS_Z0 + i * 2.4);
    scene.add(row);
  }
  // solid end walls so the stepped profile reads as one building
  for (const ex of [GS_X - GS_W / 2 - 0.5, GS_X + GS_W / 2 + 0.5]) {
    const endWall = new THREE.Mesh(new THREE.BoxGeometry(1, 10.2, 26), gsDark);
    endWall.position.set(ex, 5.1, 183);
    scene.add(endWall);
  }
  // roof canopy on columns, front AND back, with a fascia board on its edge
  const gsRoof = new THREE.Mesh(new THREE.BoxGeometry(GS_W + 6, 0.3, 27), new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.7 }));
  gsRoof.position.set(GS_X, 11.6, 183);
  scene.add(gsRoof);
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(GS_W + 6, 0.9, 0.2), poleMat);
  fascia.position.set(GS_X, 11.15, 169.6);
  scene.add(fascia);
  const colGeo = new THREE.CylinderGeometry(0.3, 0.3, 11.6, 8);
  for (const cx of [-140, -60, 20]) {
    for (const cz of [170.5, 195.5]) {
      const col = new THREE.Mesh(colGeo, poleMat);
      col.position.set(cx, 5.8, cz);
      scene.add(col);
    }
  }
  // crowd: instanced coloured dots seated on the rows
  const crowdGeo = new THREE.BoxGeometry(0.6, 0.8, 0.6);
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, 260);
  const cm = new THREE.Matrix4();
  const crowdColors = [0xff6b5e, 0x4ecdc4, 0xffd23f, 0x9b59d0, 0xffffff, 0x3f8f3a, 0x2a6f8f];
  const cc = new THREE.Color();
  for (let i = 0; i < 260; i++) {
    const row = Math.floor(rnd() * ROWS);
    cm.makeTranslation(GS_X - 95 + rnd() * 190, 1.5 + row * 1.0, GS_Z0 + row * 2.4);
    crowd.setMatrixAt(i, cm);
    crowd.setColorAt(i, cc.setHex(crowdColors[Math.floor(rnd() * crowdColors.length)]));
  }
  scene.add(crowd);

  // --- pit building on the inside of the main straight ---
  const pit = new THREE.Mesh(
    new THREE.BoxGeometry(200, 7, 12),
    new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.85 }),
  );
  pit.position.set(-60, 3.5, 132);
  scene.add(pit);
  const pitRoof = new THREE.Mesh(
    new THREE.BoxGeometry(204, 0.4, 14),
    new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.7 }),
  );
  pitRoof.position.set(-60, 7.2, 132);
  scene.add(pitRoof);
  // garage doors facing the track
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.6, metalness: 0.4 });
  for (let i = 0; i < 10; i++) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(12, 5, 0.3), doorMat);
    door.position.set(-150 + i * 20, 2.5, 138.1);
    scene.add(door);
  }

  // --- flag poles along the main straight, clear of the grandstand span ---
  // (three of the old poles stood 1 m in front of the seating rows)
  const flagPoleGeo = new THREE.CylinderGeometry(0.09, 0.09, 9, 6);
  const flagColors = [0xffd23f, 0xffffff, 0xff5533];
  const flagXs = [-260, -215, -170, 60, 130, 200];
  for (let i = 0; i < flagXs.length; i++) {
    const x = flagXs[i];
    const pole = new THREE.Mesh(flagPoleGeo, poleMat);
    pole.position.set(x, 4.5, 171);
    scene.add(pole);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 1.1),
      new THREE.MeshStandardMaterial({ color: flagColors[i % 3], roughness: 0.8, side: THREE.DoubleSide }),
    );
    flag.position.set(x + 0.95, 8.3, 171);
    flag.rotation.y = (rnd() - 0.5) * 0.6;
    scene.add(flag);
  }

  // --- floodlight poles at the ends of the straight ---
  const flPoleGeo = new THREE.CylinderGeometry(0.15, 0.2, 13, 6);
  const flHeadMat = new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.6, metalness: 0.4 });
  const flLampMat = new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffe9a0, emissiveIntensity: 1.4 });
  // floodlights moved out to ~20 m from the centreline: the old south poles
  // stood 11.6 m out, one of them 24 m from the start line, looming over
  // the cover shot like a random black stick
  for (const [fx, fz, face] of [[-250, 178, 1], [70, 178, 1], [-250, 140, -1], [70, 140, -1]]) {
    const pole = new THREE.Mesh(flPoleGeo, poleMat);
    pole.position.set(fx, 6.5, fz);
    scene.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.7, 0.4), flHeadMat);
    head.position.set(fx, 13.2, fz);
    scene.add(head);
    for (const lx of [-1.1, 0, 1.1]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.1), flLampMat);
      lamp.position.set(fx + lx, 13.2, fz + face * 0.25);
      scene.add(lamp);
    }
  }

  // --- corner furniture: tire stacks + paved runoff outside the corner ---
  // track is available here, so place them from the spline itself.
  if (track) {
    const tireGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.32, 12);
    const tireDark = new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.95 });
    const tireWhite = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.9 });
    const spots = [0.34, 0.55, 0.88]; // Turn 1, S-curves/hairpin, final corner
    // (0.22 sat on the main straight, where "outside of the corner" is
    // meaningless — the runoff landed on the pit side of the straight)
    const tireSpots = [];
    const runoffMat = new THREE.MeshStandardMaterial({ color: 0x9a9a92, roughness: 1 });
    for (const f of spots) {
      const s = f * track.length;
      const fr = pointAt(track, s);
      // Outside of the corner = away from the centre of curvature.
      // crossY > 0 is a left turn: centre on the left, outside on the
      // right, and the track normal points to the right of travel, so
      // outside = +1 there (and -1 for a right turn). The old sign was
      // inverted and put the runoff on the INSIDE of the corners.
      const t0 = fr.tan;
      const t1 = pointAt(track, s + 30).tan;
      const crossY = t0.z * t1.x - t0.x * t1.z;
      const outside = crossY > 0 ? 1 : -1;
      // paved runoff outside the corner: baked flat, yawed so its long
      // side runs along the road (the old Euler yaw skewed it up to 140 deg)
      const runoffGeo = new THREE.PlaneGeometry(26, 16);
      runoffGeo.rotateX(-Math.PI / 2);
      const runoff = new THREE.Mesh(runoffGeo, runoffMat);
      runoff.rotation.y = Math.atan2(-fr.tan.z, fr.tan.x);
      runoff.position.set(
        fr.p.x + fr.nor.x * outside * (ROAD_HALF + 13), 0.03,
        fr.p.z + fr.nor.z * outside * (ROAD_HALF + 13),
      );
      scene.add(runoff);
      // tire stacks on the OUTSIDE of the corner entry only, in the runoff
      const bx = fr.p.x + fr.nor.x * outside * (ROAD_HALF + 5);
      const bz = fr.p.z + fr.nor.z * outside * (ROAD_HALF + 5);
      for (let k = 0; k < 4; k++) tireSpots.push([bx, 0.16 + k * 0.32, bz, k === 3]);
    }
    const tires = new THREE.InstancedMesh(tireGeo, tireDark, tireSpots.length);
    const tiresW = new THREE.InstancedMesh(tireGeo, tireWhite, tireSpots.filter((t) => t[3]).length);
    const tm = new THREE.Matrix4();
    let wi = 0;
    tireSpots.forEach(([x, y, z, white], i) => {
      tm.makeTranslation(x, y, z);
      if (white) tiresW.setMatrixAt(wi++, tm);
      else tires.setMatrixAt(i - wi, tm);
    });
    tires.count = tireSpots.length - wi;
    tiresW.count = wi;
    scene.add(tires, tiresW);
  }
}
