import * as THREE from 'three';
import { Kit } from './kit.ts';

const COLORS = ['#e5402f', '#ffcf33', '#2f86d8', '#35a853', '#f0569b', '#ff8a2a'];

/** Bandeirinha de festa junina, com o corte em V embaixo. */
const pennant = () => new THREE.ShapeGeometry(new THREE.Shape([[-0.024, 0], [0.024, 0], [0.024, -0.06], [0, -0.042], [-0.024, -0.06]].map(([x, y]) => new THREE.Vector2(x, y))));

/** Varal entre dois pontos, com a barriga do cordão. O grupo gira em torno do cordão, como no vento. */
function line(from: THREE.Vector3, to: THREE.Vector3, n: number, shift: number) {
  const g = new THREE.Group();
  g.position.copy(from);
  const span = to.clone().sub(from);
  const flat = Math.hypot(span.x, span.z);
  g.rotation.y = Math.atan2(-span.z, span.x);
  const y = (t: number) => span.y * t - Math.sin(t * Math.PI) * flat * 0.07;
  const cloth = new Kit();
  const cord = new Kit();
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    cloth.add(pennant(), COLORS[(k + shift) % COLORS.length], t * flat, y(t), 0);
    cloth.add(pennant(), COLORS[(k + shift) % COLORS.length], t * flat, y(t), 0, { ry: Math.PI });
  }
  for (let k = 0; k < 8; k++) {
    const [a, b] = [k / 8, (k + 1) / 8];
    const dy = y(b) - y(a);
    cord.box(Math.hypot(flat / 8, dy) + 0.004, 0.005, 0.005, '#fff7df', ((a + b) / 2) * flat, (y(a) + y(b)) / 2, 0, { rz: Math.atan2(dy, flat / 8) });
  }
  const flags = cloth.build();
  flags.castShadow = false;
  g.add(cord.build(), flags);
  g.userData.sway = (t: number) => (flags.rotation.x = Math.sin(t * 2.6 + shift) * 0.32 + Math.sin(t * 5.3 + shift * 2) * 0.1);
  return g;
}

/**
 * Terreno em festa: varal baixo em volta do quintal, com um balãozinho.
 * Tudo fica dentro da própria casa e abaixo do telhado, para não tapar os vizinhos.
 */
export function party() {
  const g = new THREE.Group();
  const k = new Kit();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const back = [V(-0.42, 0.3, -0.75), V(0.42, 0.3, -0.75)];
  const front = [V(-0.42, 0.17, -0.3), V(0.42, 0.17, -0.3)];
  for (const p of [...back, ...front]) {
    // Mastro listrado com ponteira dourada
    for (let n = 0; n < 4; n++) k.rod(0.008, 0.008, p.y / 4, n % 2 ? '#ffffff' : '#e5402f', p.x, (p.y / 4) * n, p.z, 6);
    k.ball(0.015, '#f2bd2c', p.x, p.y + 0.01, p.z);
  }
  g.add(k.build());
  const lines = [line(back[0], back[1], 10, 0), line(front[0], back[0], 5, 2), line(back[1], front[1], 5, 4)];
  g.add(...lines);
  // Balão junino
  const b = new Kit();
  for (const [s, y] of [[1, 0.028], [-1, -0.028]]) b.add(new THREE.CylinderGeometry(s > 0 ? 0.02 : 0.048, s > 0 ? 0.048 : 0.017, 0.056, 6), s > 0 ? '#ff8a2a' : '#ffcf33', 0, y, 0);
  b.rod(0.01, 0.01, 0.012, '#5b3b29', 0, -0.074, 0, 6);
  const balloon = b.build();
  g.add(balloon);
  const seed = Math.random() * 9;
  g.userData.tick = (t: number) => {
    for (const l of lines) l.userData.sway(t + seed);
    balloon.position.set(0.36 + Math.sin(t * 0.6 + seed) * 0.02, 0.44 + Math.sin(t * 1.1 + seed) * 0.03, -0.7);
    balloon.rotation.y = t * 0.5;
  };
  g.userData.tick(0);
  return g;
}
