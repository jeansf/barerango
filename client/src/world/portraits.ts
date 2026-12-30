import * as THREE from 'three';
import { piece } from './pieces.ts';

/** Retratos dos peões, tirados uma vez de cada modelo 3D. */
const cache = new Map<string, HTMLCanvasElement>();
let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;

export function picture(kind: number, seat: number): HTMLCanvasElement {
  const key = `${kind}/${seat}`;
  const old = cache.get(key);
  if (old) return old;
  if (!studio) {
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(200, 200, false);
    renderer.toneMapping = THREE.NeutralToneMapping;
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight('#fff3e2', 2.6);
    sun.position.set(-1.5, 3, 2.5);
    scene.add(sun, new THREE.HemisphereLight('#ffffff', '#b7a48e', 2));
    studio = { renderer, scene, camera: new THREE.PerspectiveCamera(20, 1, 0.1, 20) };
  }
  const { renderer, scene, camera } = studio;
  const model = piece(kind, seat);
  model.rotation.y = 0.95;
  scene.add(model);
  const box = new THREE.Box3().setFromObject(model);
  const mid = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  camera.position.set(0, 0.9, 2).setLength(Math.max(size.y * 1.12, size.x * 1.1, size.z) / 0.31).add(mid);
  camera.lookAt(mid);
  renderer.render(scene, camera);
  scene.remove(model);
  const out = document.createElement('canvas');
  out.width = out.height = 200;
  out.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
  cache.set(key, out);
  return out;
}
