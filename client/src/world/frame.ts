import * as THREE from 'three';
import { HALF, TOP } from './layout.ts';
import { wood } from './living.ts';

/** Largura da moldura e quanto ela passa da altura do tabuleiro. */
export const RIM = 0.42;
const HIGH = TOP + 0.075;

/** Moldura de nogueira em meia-esquadria, com cantoneiras de latão. */
export function buildFrame() {
  const g = new THREE.Group();
  const map = wood('#2a1810', '#55331f', '#7c5030', 1, [0.35, 0.35]);
  const timber = new THREE.MeshStandardMaterial({ map, roughness: 0.48 });
  const brass = new THREE.MeshStandardMaterial({ color: '#c29a4e', roughness: 0.32, metalness: 0.75 });
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D) => {
    const o = new THREE.Mesh(geo, m);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const [a, b] = [HALF, HALF + RIM];
  for (let k = 0; k < 4; k++) {
    const side = new THREE.Group();
    side.rotation.y = (k * Math.PI) / 2;
    const beam = new THREE.Shape([[-a, a], [a, a], [b, b], [-b, b]].map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ExtrudeGeometry(beam, { depth: HIGH - 0.05, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelOffset: -0.025, bevelSegments: 3 }).rotateX(Math.PI / 2).translate(0, HIGH - 0.025, 0);
    // rotateX leva o y do desenho para +z.
    put(geo, timber, side);
    // Cantoneira em L sobre o encontro das duas peças
    const L = 0.86;
    const plate = new THREE.Shape([[b, b], [b, b - L], [b - 0.1, b - L - 0.05], [a + 0.05, b - L + 0.03], [a + 0.05, a + 0.05], [b - L + 0.03, a + 0.05], [b - L - 0.05, b - 0.1], [b - L, b]].map(([x, z]) => new THREE.Vector2(x, z)));
    put(new THREE.ExtrudeGeometry(plate, { depth: 0.012, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }).rotateX(Math.PI / 2).translate(0, HIGH + 0.02, 0), brass, side);
    for (const [w, d, x, z] of [[0.02, L, b + 0.006, b - L / 2], [L, 0.02, b - L / 2, b + 0.006]]) put(new THREE.BoxGeometry(w, HIGH - 0.02, d), brass, side).position.set(x, HIGH / 2 + 0.01, z);
    const mid = (a + b) / 2 + 0.02;
    for (const [x, z] of [[mid, mid], [mid, b - L + 0.14], [b - L + 0.14, mid]]) put(new THREE.SphereGeometry(0.035, 14, 8), brass, side).position.set(x, HIGH + 0.018, z);
    g.add(side);
  }
  const base = put(new THREE.BoxGeometry(a * 2, TOP - 0.01, a * 2), timber, g);
  base.position.y = (TOP - 0.01) / 2;
  return g;
}
