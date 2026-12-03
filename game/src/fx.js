// fx.js — drift sparks and skid marks. Skid marks are fading dark quads
// laid on the road; sparks are a small pooled particle system.
import * as THREE from '../vendor/three.module.min.js';

export function makeFx(scene) {
  const skidGeo = new THREE.PlaneGeometry(0.5, 1.6);
  const skidMat = new THREE.MeshBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.55, depthWrite: false });
  const skids = [];
  for (let i = 0; i < 220; i++) {
    const m = new THREE.Mesh(skidGeo, skidMat.clone());
    m.visible = false;
    m.rotation.x = -Math.PI / 2;
    scene.add(m);
    skids.push({ mesh: m, life: 0 });
  }
  let skidIdx = 0;

  const SPARKS = 240;
  const sparkGeo = new THREE.BufferGeometry();
  const sparkPos = new Float32Array(SPARKS * 3);
  const sparkVel = [];
  for (let i = 0; i < SPARKS; i++) sparkVel.push(new THREE.Vector3());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({ color: 0xffc23f, size: 0.55, transparent: true, opacity: 0.95, sizeAttenuation: true });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  scene.add(sparks);
  const sparkLife = new Float32Array(SPARKS);
  let sparkIdx = 0;

  return {
    addSkid(x, z, heading) {
      const s = skids[skidIdx];
      skidIdx = (skidIdx + 1) % skids.length;
      s.mesh.visible = true;
      s.mesh.position.set(x, 0.07, z);
      s.mesh.rotation.z = -heading;
      s.mesh.material.opacity = 0.55;
      s.life = 1;
    },
    burst(x, y, z, n) {
      for (let k = 0; k < n; k++) {
        const i = sparkIdx;
        sparkIdx = (sparkIdx + 1) % SPARKS;
        sparkPos[i * 3] = x; sparkPos[i * 3 + 1] = y; sparkPos[i * 3 + 2] = z;
        sparkVel[i].set((Math.random() - 0.5) * 9, Math.random() * 6 + 2, (Math.random() - 0.5) * 9);
        sparkLife[i] = 1;
      }
      sparkGeo.attributes.position.needsUpdate = true;
    },
    update(dt) {
      for (const s of skids) {
        if (!s.mesh.visible) continue;
        s.life -= dt * 0.12;
        if (s.life <= 0) { s.mesh.visible = false; continue; }
        s.mesh.material.opacity = 0.55 * s.life;
      }
      let any = false;
      for (let i = 0; i < SPARKS; i++) {
        if (sparkLife[i] <= 0) continue;
        any = true;
        sparkLife[i] -= dt * 2.2;
        sparkVel[i].y -= 18 * dt;
        sparkPos[i * 3] += sparkVel[i].x * dt;
        sparkPos[i * 3 + 1] += sparkVel[i].y * dt;
        sparkPos[i * 3 + 2] += sparkVel[i].z * dt;
        if (sparkPos[i * 3 + 1] < 0.05) { sparkPos[i * 3 + 1] = 0.05; sparkVel[i].y *= -0.4; }
      }
      if (any) sparkGeo.attributes.position.needsUpdate = true;
    },
  };
}
