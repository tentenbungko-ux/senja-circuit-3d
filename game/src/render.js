// render.js — renderer, lights and fog for the sunset coast look.
import * as THREE from '../vendor/three.module.min.js';

export function makeRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
  return renderer;
}

export function makeScene() {
  const scene = new THREE.Scene();
  // warm sunset haze; the sky dome itself is unfogged
  scene.fog = new THREE.Fog(0xe08a4a, 350, 2000);

  // low sun from the west, warm and long-shadowed
  const sun = new THREE.DirectionalLight(0xffb36b, 2.6);
  sun.position.set(-700, 260, -500);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -260;
  sun.shadow.camera.right = 260;
  sun.shadow.camera.top = 260;
  sun.shadow.camera.bottom = -260;
  sun.shadow.camera.far = 2200;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // sky bounce + ground bounce
  const hemi = new THREE.HemisphereLight(0xff9a5a, 0x8a6a4a, 0.85);
  scene.add(hemi);
  const fill = new THREE.DirectionalLight(0x7a86ff, 0.35);
  fill.position.set(400, 300, 600);
  scene.add(fill);

  return { scene, sun };
}

// Keep the shadow camera following the player so shadows stay crisp.
export function followShadows(sun, x, z) {
  sun.position.set(x - 700, 260, z - 500);
  sun.target.position.set(x, 0, z);
  sun.target.updateMatrixWorld();
}
