import * as THREE from 'three';
import type { Tile } from '../../../shared/types.ts';
import { FONT, LUCK } from '../theme.ts';
import { icon, shore } from './board.ts';
import { CARD } from './card.ts';
import { fuse, Kit, tree } from './kit.ts';
import { at, screen, TOP } from './layout.ts';

/** Maquetes de Brasília: nos cantos do tabuleiro e no miolo, só com formas básicas. */
const mat = (color: string, roughness = 0.6, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

const white = mat('#f7f7f3', 0.55);
const concrete = mat('#d5d3ca', 0.8);
const dark = mat('#23343a', 0.35, 0.3);
const steel = mat('#8f9ca1', 0.4, 0.6);
const red = mat('#d13a23', 0.5);

function add(g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  g.add(o);
  return o;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (a: number, b: number, h: number, n = 24) => new THREE.CylinderGeometry(a, b, h, n);

/** Coroa de colunas curvas que se abrem no topo. */
export function cathedral(crown: THREE.Material, glass: THREE.Material) {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([[0.24, 0], [0.15, 0.17], [0.085, 0.34], [0.09, 0.42], [0.15, 0.52]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const rib = new THREE.TubeGeometry(curve, 14, 0.016, 6);
  for (let k = 0; k < 16; k++) add(g, rib, crown).rotation.y = (k * Math.PI) / 8;
  add(g, new THREE.LatheGeometry([[0.225, 0], [0.14, 0.17], [0.078, 0.34], [0, 0.36]].map(([x, y]) => new THREE.Vector2(x, y)), 32), glass);
  return g;
}

/** Maquete com partes que se mexem. `t` em segundos; `joy` vai de 0 a 1 quando algo acontece ali. */
interface Living {
  group: THREE.Group;
  tick(t: number, joy: number): void;
}

const alive = (build: (g: THREE.Group) => Living['tick']): Living => {
  const group = new THREE.Group();
  return { group, tick: build(group) };
};
const TAU = Math.PI * 2;

/** Pano que ondula a partir do mastro. */
function cloth(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  el.width = 192;
  el.height = Math.round((192 * h) / w);
  const c = el.getContext('2d')!;
  c.scale(192, 192);
  paint(c);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(w, h, 10, 1).translate(w / 2, 0, 0);
  const o = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
  o.castShadow = true;
  const p = geo.attributes.position;
  return {
    o,
    wave(t: number, force = 1) {
      for (let k = 0; k < p.count; k++) p.setZ(k, Math.sin(t * 6 - p.getX(k) * 22) * p.getX(k) * 0.16 * force);
      p.needsUpdate = true;
      geo.computeVertexNormals();
    },
  };
}

/** Partida: a sede do Banco Central, com quatro torres de concreto em cruz e o vidro escuro entre elas; dali sai o salário. */
const start = () => alive((g) => {
  const k = new Kit();
  const STONE = '#c9b48f';
  const RIB = '#b39c76';
  const GLASS = '#2b2a30';
  // Embasamento largo, com jardim em cima
  k.box(1.14, 0.09, 0.66, '#8f989b', 0, 0, 0).box(1.1, 0.05, 0.665, '#22262b', 0, 0.018, 0).box(1.16, 0.014, 0.68, '#d6d8d4', 0, 0.09, 0);
  for (let n = 0; n < 10; n++) k.box(0.007, 0.05, 0.67, '#7d8689', -0.5 + n * 0.111, 0.018, 0);
  for (const [x, z] of [[-0.47, 0.22], [-0.38, 0.27], [0.47, 0.22], [0.38, 0.27], [-0.5, -0.2], [0.5, -0.2]]) k.ball(0.036, x < 0 ? '#5d8a3f' : '#6f9a48', x, 0.12, z);
  const y0 = 0.104;
  // Torres: a da frente e as dos lados passam da altura do vidro
  const tower = (x: number, z: number, h: number, w: number, d: number) => {
    k.box(w, h, d, STONE, x, y0, z);
    for (let n = 0; n < 4; n++) k.box(0.008, h + 0.001, d + 0.008, RIB, x - w / 2 + (w / 4) * (n + 0.5), y0, z);
    for (let n = 0; n < 3; n++) k.box(w + 0.008, h + 0.001, 0.008, RIB, x, y0, z - d / 2 + (d / 3) * (n + 0.5));
  };
  tower(0, 0.13, 0.98, 0.13, 0.13);
  tower(0, -0.15, 0.95, 0.13, 0.13);
  tower(-0.19, -0.01, 0.95, 0.1, 0.15);
  tower(0.19, -0.01, 0.95, 0.1, 0.15);
  // Vidro em dois volumes: a faixa vazada fica a um quarto da altura
  for (const [y, h] of [[0.07, 0.2], [0.31, 0.53]]) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const [x, z] = [sx * 0.148, sz * 0.115 - 0.01];
      k.box(0.17, h, 0.15, GLASS, x, y0 + y, z);
      for (let f = 1; f < h / 0.045; f++) k.box(0.173, 0.004, 0.153, f % 4 === 2 ? '#c99a4a' : '#55525a', x, y0 + y + f * 0.045, z);
      for (let n = 0; n < 5; n++) k.box(0.004, h, 0.155, '#4a474f', x - 0.068 + n * 0.034, y0 + y, z);
      k.box(0.174, 0.012, 0.154, '#8b7a5c', x, y0 + y + h, z);
    }
  }
  for (const [x, z, h] of [[0, 0.13, 0.98], [-0.19, 0, 0.95], [0.19, 0, 0.95]]) k.rod(0.002, 0.003, 0.09, '#8f9ca1', x, y0 + h, z, 5);
  g.add(k.build());
  const flags = [-1, 1].map((s) => {
    add(g, cyl(0.01, 0.014, 0.62, 8), white, s * 0.62, 0.31, 0.24);
    const f = cloth(0.24, 0.16, (c) => {
      c.fillStyle = s < 0 ? '#1d9a4b' : '#f4f6f2';
      c.fillRect(0, 0, 1, 1);
      c.fillStyle = '#ffd21f';
      c.beginPath();
      for (const [x, y] of [[0.5, 0.07], [0.9, 0.333], [0.5, 0.6], [0.1, 0.333]]) c.lineTo(x, y);
      c.fill();
      c.fillStyle = s < 0 ? '#23408e' : '#1d9a4b';
      c.beginPath();
      c.arc(0.5, 0.333, 0.13, 0, 7);
      c.fill();
    });
    f.o.position.set(s * 0.62, 0.53, 0.24);
    g.add(f.o);
    return f;
  });
  const gold = mat('#f0b92c', 0.3, 0.55);
  const coins = [0, 1, 2, 3, 4, 5].map(() => add(g, cyl(0.045, 0.045, 0.013, 22).rotateX(Math.PI / 2), gold));
  return (t, joy) => {
    flags.forEach((f, k) => f.wave(t + k, 1 + joy));
    // Moedas em volta do prédio; quando alguém passa, a roda abre e acelera.
    coins.forEach((c, k) => {
      const a = t * (0.7 + joy * 0.8) + (k * TAU) / 6;
      const r = 0.36 + joy * 0.12;
      c.position.set(Math.cos(a) * r, 0.62 + Math.sin(t * 2 + k * 2) * 0.05 + joy * 0.16, Math.sin(a) * r * 0.8);
      c.rotation.y = t * 3 + k;
    });
  };
});

/** Copa: a torcida faz a ola, a bola não para e os refletores acendem quando alguém chega. */
const stadium = () => alive((g) => {
  add(g, cyl(0.52, 0.52, 0.03, 48), concrete, 0, 0.015);
  const field = add(g, cyl(0.24, 0.24, 0.03, 40), mat('#4faa3c', 0.9), 0, 0.04);
  field.scale.x = 1.25;
  const marks = new Kit().box(0.004, 0.002, 0.42, '#ffffff', 0, 0.056).add(new THREE.TorusGeometry(0.06, 0.003, 4, 24), '#ffffff', 0, 0.057, 0, { rx: Math.PI / 2 });
  for (const s of [-1, 1]) marks.box(0.004, 0.045, 0.004, '#ffffff', s * 0.25, 0.056, -0.04).box(0.004, 0.045, 0.004, '#ffffff', s * 0.25, 0.056, 0.04).box(0.004, 0.004, 0.084, '#ffffff', s * 0.25, 0.1, 0);
  g.add(marks.build());
  add(g, new THREE.LatheGeometry([[0.29, 0.04], [0.43, 0.24], [0.45, 0.24], [0.45, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)), 48), mat('#c8452f', 0.8));
  const shell = new Kit();
  for (let k = 0; k < 40; k++) {
    const a = (k * Math.PI) / 20;
    shell.rod(0.011, 0.011, 0.34, '#f7f7f3', Math.cos(a) * 0.5, 0.01, Math.sin(a) * 0.5, 6);
  }
  g.add(shell.build());
  const roof = add(g, new THREE.RingGeometry(0.36, 0.56, 56).rotateX(-Math.PI / 2), mat('#f7f7f3', 0.5, 0, { side: THREE.DoubleSide }), 0, 0.36);
  roof.receiveShadow = false;
  add(g, new THREE.TorusGeometry(0.56, 0.018, 8, 56).rotateX(Math.PI / 2), white, 0, 0.36);
  const N = 132;
  const crowd = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 6, 5), mat('#ffffff', 0.8), N);
  const tint = new THREE.Color();
  for (let k = 0; k < N; k++) crowd.setColorAt(k, tint.set(['#ffd21f', '#1d9a4b', '#ffffff', '#2f74bf', '#ffd21f'][(k * 7) % 5]));
  g.add(crowd);
  const lamp = mat('#fff6cf', 0.4, 0, { emissive: '#fff0b0', emissiveIntensity: 0.4 });
  const flags = [0, 1, 2, 3].map((k) => {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const [x, z] = [Math.cos(a) * 0.55, Math.sin(a) * 0.55];
    add(g, cyl(0.007, 0.007, 0.34, 6), steel, x, 0.52, z);
    add(g, box(0.07, 0.04, 0.02), lamp, x, 0.5, z).rotation.y = -a + Math.PI / 2;
    const f = cloth(0.13, 0.085, (c) => {
      c.fillStyle = ['#ffd21f', '#1d9a4b', '#2f74bf', '#ffffff'][k];
      c.fillRect(0, 0, 1, 1);
    });
    f.o.position.set(x, 0.645, z);
    g.add(f.o);
    return f;
  });
  const ball = add(g, new THREE.IcosahedronGeometry(0.026, 1), mat('#ffffff', 0.4));
  const o = new THREE.Object3D();
  return (t, joy) => {
    for (let k = 0; k < N; k++) {
      const row = k % 3;
      const a = (k / N) * TAU;
      // Ola: uma crista que corre pela arquibancada; na comemoração todo mundo pula.
      const wave = Math.max(0, Math.cos(a - t * 1.7)) ** 10 + joy * Math.abs(Math.sin(t * 9 + k));
      o.position.set(Math.cos(a) * (0.32 + row * 0.042), 0.105 + row * 0.055 + wave * 0.045, Math.sin(a) * (0.32 + row * 0.042));
      o.updateMatrix();
      crowd.setMatrixAt(k, o.matrix);
    }
    crowd.instanceMatrix.needsUpdate = true;
    const x = Math.sin(t * 0.83) * 0.2;
    ball.position.set(x, 0.08 + Math.abs(Math.sin(t * 3.1)) * (0.09 + joy * 0.35), Math.sin(t * 1.27) * 0.13);
    ball.rotation.set(t * 4, 0, -t * 5);
    lamp.emissiveIntensity = 0.4 + joy * (1.6 + Math.sin(t * 18));
    flags.forEach((f, k) => f.wave(t + k, 1.4));
  };
});

/** Ônibus interestadual, de frente para -x. */
export function coach(color = '#1f6fc4') {
  const k = new Kit();
  k.box(0.46, 0.13, 0.13, '#f8f8f5', 0, 0.035, 0).box(0.44, 0.02, 0.126, '#e4e6e6', 0, 0.165, 0);
  k.box(0.465, 0.03, 0.134, color, 0, 0.055, 0).box(0.1, 0.09, 0.134, color, 0.16, 0.036, 0);
  k.box(0.4, 0.052, 0.135, '#22343c', 0.012, 0.1, 0).box(0.012, 0.085, 0.11, '#22343c', -0.226, 0.072, 0);
  for (let n = 0; n < 5; n++) k.box(0.008, 0.052, 0.137, '#f8f8f5', -0.15 + n * 0.075, 0.1, 0);
  for (const x of [-0.14, 0.12, 0.18]) for (const z of [-0.06, 0.06]) k.rod(0.03, 0.03, 0.022, '#1c2225', x, 0.019, z, 14, { rx: Math.PI / 2 }).rod(0.013, 0.013, 0.026, '#cfd5d6', x, 0.017, z, 10, { rx: Math.PI / 2 });
  for (const z of [-0.045, 0.045]) k.box(0.006, 0.018, 0.024, '#ffe9a0', -0.233, 0.05, z).box(0.006, 0.02, 0.02, '#d43a2a', 0.232, 0.06, z);
  k.box(0.12, 0.022, 0.09, '#c9cfd0', 0.06, 0.185, 0);
  return k.build();
}

/** Placa plana com as bordas aparentes: `pts` em (x, y, z), vistos de cima no sentido horário. */
function slab(k: Kit, faces: [number, number, number][][], thick: number, color: string, under: string) {
  const tri = (list: number[][], tint: string) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
    geo.computeVertexNormals();
    k.add(geo, tint);
  };
  for (const f of faces) {
    const low = f.map(([x, y, z]) => [x, y - thick, z]);
    tri([f[0], f[2], f[1]], color);
    tri(low, under);
    f.forEach((a, n) => {
      const m = (n + 1) % 3;
      tri([a, f[m], low[n]], '#ffffff');
      tri([f[m], low[m], low[n]], '#ffffff');
    });
  }
}

/** Rodoviária Interestadual: grande cobertura branca dobrada, suspensa por dois mastros, com o embarque em meia-lua. */
const station = () => alive((g) => {
  const k = new Kit();
  const arc = (inner: number, outer: number, depth: number, a = 0.1) => {
    const s = new THREE.Shape();
    s.absarc(0, 0, outer, Math.PI + a, Math.PI * 2 - a, false);
    s.absarc(0, 0, inner, Math.PI * 2 - a, Math.PI + a, true);
    return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 36 }).rotateX(-Math.PI / 2);
  };
  // Pátio dos ônibus e plataforma, em arco à frente do saguão
  k.add(arc(0.3, 0.86, 0.012, 0), '#59636a', 0, 0, -0.12);
  for (let n = 0; n < 14; n++) {
    const a = 0.2 + (n / 13) * (Math.PI - 0.4);
    k.box(0.07, 0.002, 0.012, '#ffffff', Math.cos(a) * 0.74, 0.013, -0.12 + Math.sin(a) * 0.74, { ry: -a + Math.PI / 2 });
  }
  k.add(arc(0.36, 0.5, 0.02), '#d7dad8', 0, 0.012, -0.12);
  // Marquise em meia-lua sobre pilares finos
  k.add(arc(0.35, 0.53, 0.026), '#fbfbf8', 0, 0.15, -0.12);
  for (let n = 0; n < 9; n++) {
    const a = 0.24 + (n / 8) * (Math.PI - 0.48);
    k.rod(0.008, 0.008, 0.13, '#e9ecec', Math.cos(a) * 0.43, 0.02, -0.12 + Math.sin(a) * 0.43, 8);
  }
  // Saguão envidraçado
  k.box(0.94, 0.014, 0.42, '#d7dad8', 0, 0, -0.2);
  k.box(0.78, 0.17, 0.26, '#4f8296', 0, 0.014, -0.2);
  for (let n = 0; n < 12; n++) k.box(0.009, 0.17, 0.268, '#f4f6f5', -0.385 + n * 0.07, 0.014, -0.2);
  k.box(0.79, 0.012, 0.27, '#ffffff', 0, 0.1, -0.2);
  // Cobertura: quatro pontas, as laterais altas e o vinco baixo no meio
  const [left, right, front, back]: [number, number, number][] = [[-0.74, 0.4, -0.22], [0.74, 0.4, -0.22], [0, 0.215, 0.2], [0, 0.27, -0.56]];
  slab(k, [[left, back, front], [back, right, front]], 0.03, '#fdfdfb', '#c9d0d1');
  for (const [x, z] of [[-0.46, -0.24], [0.46, -0.24], [-0.22, 0.0], [0.22, 0.0]]) k.rod(0.013, 0.016, 0.3, '#eef0ef', x, 0, z, 8);
  // Mastros: pirâmides de tubos que seguram a cobertura
  const tube = (a: THREE.Vector3, b: THREE.Vector3, w: number) => {
    const d = b.clone().sub(a);
    const o = new THREE.Object3D();
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    const e = new THREE.Euler().setFromQuaternion(o.quaternion);
    k.add(new THREE.CylinderGeometry(w, w, d.length(), 7), '#ffffff', (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, { rx: e.x, ry: e.y, rz: e.z });
  };
  for (const s of [-1, 1]) {
    const apex = new THREE.Vector3(s * 0.27, 0.72, -0.2);
    for (const [x, z] of [[0.04, -0.2], [0.55, -0.2], [0.25, -0.38], [0.25, 0]]) tube(new THREE.Vector3(s * x, 0.24 + Math.abs(x) * 0.18, z), apex, 0.008);
    for (const d of [-0.018, 0.018]) tube(new THREE.Vector3(s * 0.27 + d, 0.26, -0.2), apex, 0.007);
    k.ball(0.017, '#f08a3c', apex.x, apex.y, apex.z);
  }
  g.add(k.build());
  const parked = [0.62, 1.12, 2.02, 2.52].map((a, n) => {
    const b = coach(['#d8553d', '#2f8f57', '#e0a92e', '#7343a6'][n]);
    b.scale.setScalar(0.42);
    b.position.set(Math.cos(a) * 0.56, 0.013, -0.12 + Math.sin(a) * 0.56);
    b.rotation.y = -a + Math.PI;
    g.add(b);
    return b;
  });
  const bus = coach();
  g.add(bus);
  return (t, joy) => {
    // Entra pela direita, para na plataforma e sai pela esquerda; encolhe nas pontas, como quem some na estrada.
    const k = (t % 10) / 10;
    const soft = (v: number) => { const x = Math.min(1, Math.max(0, v)); return x * x * (3 - 2 * x); };
    const a = 0.08 + (Math.PI / 2 - 0.08) * (soft(k / 0.36) + soft((k - 0.58) / 0.36));
    bus.position.set(Math.cos(a) * 0.75, 0.013 + Math.abs(Math.sin(t * 14)) * 0.003, -0.12 + Math.sin(a) * 0.75);
    bus.rotation.y = -a + Math.PI / 2;
    bus.scale.setScalar(0.56 * Math.max(0.001, Math.min(1, k / 0.06, (0.94 - k) / 0.06)));
    parked.forEach((b, n) => (b.position.y = 0.013 + joy * Math.abs(Math.sin(t * 9 + n)) * 0.05));
  };
});

/** Placa com texto de uma linha. */
function sign(text: string, w: number, h: number, floor: string | null, ink: string, weight = 800) {
  const el = document.createElement('canvas');
  el.width = 512;
  el.height = Math.round((512 * h) / w);
  const c = el.getContext('2d')!;
  if (floor) {
    c.fillStyle = floor;
    c.fillRect(0, 0, el.width, el.height);
  }
  c.fillStyle = ink;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `${weight} ${el.height * 0.8}px ${FONT}`;
  c.fillText(text, 256, el.height * 0.54, 490);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: !floor, toneMapped: false }));
}

/** Na Hora: posto envidraçado com guichês, relógio que anda, painel que chama a senha e fila que avança. */
const office = () => alive((g) => {
  const k = new Kit();
  const BLUE = '#1b63c0';
  k.box(1.2, 0.02, 0.74, '#dfe3e2', 0, 0, 0.02);
  for (let n = 0; n < 5; n++) k.box(0.004, 0.001, 0.74, '#c3c9c9', -0.4 + n * 0.2, 0.0205, 0.02);
  // Fundo, laterais e laje
  k.box(1.06, 0.36, 0.03, '#f3f5f3', 0, 0.02, -0.33).box(0.03, 0.36, 0.36, '#ffffff', -0.515, 0.02, -0.165).box(0.03, 0.36, 0.36, '#ffffff', 0.515, 0.02, -0.165);
  k.box(1.02, 0.09, 0.012, BLUE, 0, 0.24, -0.31);
  // Guichês numerados, cada um com atendente
  k.box(0.92, 0.1, 0.07, '#ffffff', 0, 0.02, -0.2).box(0.94, 0.012, 0.09, '#2a3b44', 0, 0.12, -0.2);
  for (let n = 0; n < 4; n++) {
    const x = -0.345 + n * 0.23;
    k.box(0.07, 0.05, 0.008, '#1c2a33', x + 0.05, 0.135, -0.19).box(0.008, 0.1, 0.07, '#cfe3ee', x + 0.115, 0.13, -0.2);
    k.add(new THREE.CapsuleGeometry(0.026, 0.05, 4, 8), ['#1b63c0', '#2f8f57', '#e0a92e', '#1b63c0'][n], x - 0.03, 0.15, -0.265).ball(0.024, ['#8a5a3a', '#c98f66', '#6b4229', '#e0b090'][n], x - 0.03, 0.222, -0.265);
    k.box(0.06, 0.035, 0.004, '#ffffff', x, 0.27, -0.302);
  }
  // Fachada: marquise azul com friso verde e amarelo, pilares e caixilhos
  k.box(1.16, 0.15, 0.5, BLUE, 0, 0.38, -0.13).box(1.165, 0.018, 0.505, '#ffd21f', 0, 0.385, -0.13).box(1.165, 0.018, 0.505, '#2f9a55', 0, 0.403, -0.13).box(1.1, 0.02, 0.44, '#e9eceb', 0, 0.53, -0.13);
  for (const x of [-0.52, -0.2, 0.2, 0.52]) k.box(0.022, 0.36, 0.022, '#ffffff', x, 0.02, 0.02);
  k.box(1.04, 0.014, 0.014, '#ffffff', 0, 0.28, 0.02);
  // Aparelhos na laje, jardineiras e organizador de fila
  k.box(0.14, 0.05, 0.1, '#b9c1c2', -0.4, 0.55, -0.22).box(0.1, 0.04, 0.08, '#b9c1c2', 0.42, 0.55, -0.24);
  for (const x of [-0.5, 0.5]) k.box(0.16, 0.05, 0.08, '#c9b79a', x, 0.02, 0.12), k.ball(0.04, '#5d8a3f', x - 0.035, 0.09, 0.12), k.ball(0.035, '#6f9a48', x + 0.035, 0.085, 0.12);
  for (let n = 0; n < 4; n++) k.rod(0.007, 0.012, 0.09, '#8a949a', -0.3 + n * 0.17, 0.02, 0.29, 8), n < 3 && k.box(0.17, 0.01, 0.004, '#c8402f', -0.215 + n * 0.17, 0.088, 0.29);
  g.add(k.build());
  // Vidros dos lados da porta
  const glass = new THREE.MeshStandardMaterial({ color: '#a9d8ee', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.3 });
  for (const x of [-0.36, 0.36]) {
    const pane = new THREE.Mesh(box(0.3, 0.34, 0.006), glass);
    pane.position.set(x, 0.2, 0.02);
    g.add(pane);
  }
  const name = sign('Na Hora', 0.6, 0.125, null, '#ffffff');
  name.position.set(0.12, 0.463, 0.1225);
  g.add(name);
  // Relógio grande na fachada
  const clock = new THREE.Group();
  const rim = add(clock, cyl(0.135, 0.135, 0.03, 40).rotateX(Math.PI / 2), mat('#ffd21f', 0.45));
  rim.castShadow = true;
  add(clock, cyl(0.115, 0.115, 0.034, 40).rotateX(Math.PI / 2), mat('#ffffff', 0.5), 0, 0, 0.001);
  const ticks = new Kit();
  for (let n = 0; n < 12; n++) ticks.box(n % 3 ? 0.006 : 0.011, 0.018, 0.003, '#173a6b', Math.sin((n * TAU) / 12) * 0.096, Math.cos((n * TAU) / 12) * 0.096 - 0.009, 0.019, { rz: (-n * TAU) / 12 });
  clock.add(ticks.build());
  const hand = (len: number, w: number, color: string, z: number) => add(clock, box(w, len, 0.004).translate(0, len / 2 - 0.01, 0), mat(color, 0.5), 0, 0, z);
  const hour = hand(0.066, 0.015, '#173a6b', 0.021);
  const minute = hand(0.092, 0.011, '#173a6b', 0.024);
  add(clock, cyl(0.012, 0.012, 0.012, 14).rotateX(Math.PI / 2), mat('#d8402c', 0.5), 0, 0, 0.024);
  clock.position.set(-0.35, 0.5, 0.135);
  g.add(clock);
  // Painel de senhas, num totem ao lado da porta
  add(g, cyl(0.012, 0.012, 0.44, 8), steel, 0.66, 0.22, 0.16);
  add(g, box(0.3, 0.19, 0.03), dark, 0.62, 0.5, 0.16);
  const el = document.createElement('canvas');
  el.width = 256;
  el.height = 150;
  const x = el.getContext('2d')!;
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  let shown = '';
  const show = (n: number, on: boolean) => {
    const key = `${n}${on}`;
    if (key === shown) return;
    shown = key;
    x.fillStyle = '#16181a';
    x.fillRect(0, 0, 256, 150);
    x.textAlign = 'center';
    x.fillStyle = '#e8eef0';
    x.font = `700 34px ${FONT}`;
    x.fillText('SENHA', 128, 42);
    x.fillStyle = on ? '#ff5a3c' : '#5a2219';
    x.font = `800 78px ${FONT}`;
    x.fillText(`A${n}`, 128, 122);
    map.needsUpdate = true;
  };
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.164), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  face.position.set(0.62, 0.5, 0.177);
  g.add(face);
  const people = ['#d96c42', '#7b55b8', '#dba62f', '#17908f', '#b83f6a', '#3f77b8'].map((c, i) => {
    const o = new Kit().add(new THREE.CapsuleGeometry(0.028, 0.06, 4, 8), c, 0, 0.06).ball(0.026, ['#8a5a3a', '#c98f66', '#6b4229'][i % 3], 0, 0.145).box(0.03, 0.022, 0.004, '#ffffff', 0.01, 0.07, 0.03).build();
    g.add(o);
    return o;
  });
  return (t, joy) => {
    const step = 2.8;
    const turn = Math.floor(t / step);
    const k = (t % step) / step;
    minute.rotation.z = -t * 0.5 - joy * t * 0.2;
    hour.rotation.z = -t * 0.5 / 12 - 1.05;
    show(901 + (turn % 98), k > 0.36 || Math.floor(t * 8) % 2 === 0);
    // Nos primeiros instantes da chamada todos avançam uma vaga; quem estava na frente entra.
    const go = Math.min(1, k / 0.3);
    people.forEach((o, i) => {
      const slot = (((i - turn) % 6) + 6) % 6;
      const at = slot - go;
      o.position.set(0.27 - at * 0.13, 0.02 + Math.abs(Math.sin(go * Math.PI * 2)) * 0.03 + joy * Math.abs(Math.sin(t * 10 + i)) * 0.05, 0.22 + (slot % 2) * 0.02);
      const s = slot === 0 ? 1 - go : slot === 5 ? go : 1;
      o.scale.setScalar(Math.max(0.001, s));
      o.position.x = slot === 5 ? 0.27 - 4 * 0.13 : o.position.x;
      // Quem é chamado entra pela porta.
      if (slot === 0) o.position.set(0.27 - go * 0.27, o.position.y, 0.22 - go * 0.24);
    });
  };
});

/** Museu da República: cúpula branca com a rampa em volta. */
function museum() {
  const k = new Kit();
  k.rod(0.44, 0.46, 0.02, '#d5d3ca', 0, 0, 0, 40);
  k.add(new THREE.SphereGeometry(0.33, 36, 16, 0, TAU, 0, Math.PI / 2), '#fbfbf8', 0, 0.02, 0);
  k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.3, 0.13, 0.12], [-0.46, 0.14, 0.2], [-0.42, 0.12, 0.42], [-0.08, 0.1, 0.44], [0.13, 0.08, 0.31]].map(([x, y, z]) => new THREE.Vector3(x, y, z))), 24, 0.022, 6), '#eceae2');
  k.box(0.09, 0.1, 0.02, '#2b3c42', 0.12, 0.02, 0.312);
  k.box(0.5, 0.012, 0.09, '#e3e0d6', 0.42, 0.02, 0.2, { rz: -0.04 });
  return k.build();
}

/** Torres gêmeas, cúpula e cúpula invertida. */
export function congress() {
  const g = new THREE.Group();
  add(g, box(1.05, 0.07, 0.3), white, 0, 0.035);
  for (const x of [-0.05, 0.05]) {
    add(g, box(0.06, 0.62, 0.17), white, x, 0.38, -0.05);
    add(g, box(0.062, 0.56, 0.12), dark, x, 0.38, -0.02);
  }
  add(g, box(0.06, 0.05, 0.05), white, 0, 0.42, -0.05);
  const dome = new THREE.SphereGeometry(0.13, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  add(g, dome, white, -0.33, 0.07).scale.y = 0.65;
  const bowl = add(g, dome, mat('#f7f7f3', 0.55, 0, { side: THREE.DoubleSide }), 0.33, 0.16);
  bowl.scale.y = -0.7;
  add(g, cyl(0.125, 0.125, 0.01, 28), concrete, 0.33, 0.155);
  return g;
}

/** Ponte de três arcos, de uma margem à outra. */
function bridge() {
  const g = new THREE.Group();
  const deck = new Kit().box(1.5, 0.028, 0.13, '#59636a', 0, 0.115).box(1.5, 0.036, 0.012, '#f7f7f3', 0, 0.115, -0.066).box(1.5, 0.036, 0.012, '#f7f7f3', 0, 0.115, 0.066);
  for (let n = 0; n < 11; n++) deck.box(0.06, 0.002, 0.008, '#ffffff', -0.68 + n * 0.136, 0.143);
  // Rampas nas cabeceiras e pilares dentro da água
  for (const s of [-1, 1]) deck.box(0.2, 0.03, 0.13, '#59636a', s * 0.83, 0.062, 0, { rz: -s * 0.55 }).box(0.1, 0.12, 0.17, '#d5d3ca', s * 0.74, 0);
  for (const x of [-0.24, 0.24]) deck.box(0.05, 0.12, 0.2, '#e6e4dc', x, 0);
  g.add(deck.build());
  for (const k of [-1, 0, 1]) {
    const s = k % 2 ? 1 : -1;
    const pts = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      return new THREE.Vector3((k - 0.5 + t) * 0.48, 0.03 + Math.sin(t * Math.PI) * 0.42, s * (t - 0.5) * 0.3);
    });
    add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.019, 8), white);
    for (let i = 3; i < 10; i++) {
      const p = pts[i];
      add(g, cyl(0.003, 0.003, p.y - 0.13, 4), steel, p.x, 0.13 + (p.y - 0.13) / 2, p.z * 0.7);
    }
  }
  return g;
}

/** Ministérios: dois renques de blocos iguais ao longo da Esplanada. */
function ministries() {
  const k = new Kit();
  for (const s of [-1, 1]) for (let n = 0; n < 6; n++) {
    const z = n * 0.165;
    k.box(0.21, 0.13, 0.062, '#f4f2ea', s * 0.43, 0, z).box(0.2, 0.1, 0.066, '#5f9488', s * 0.43, 0.014, z).box(0.215, 0.012, 0.068, '#ffffff', s * 0.43, 0.13, z);
  }
  return k.build();
}

/** Memorial JK: a coluna com a meia-lua e a figura de braço erguido sobre a base de mármore. */
function memorial() {
  const k = new Kit();
  k.box(0.9, 0.02, 0.46, '#dcd8cc', 0, 0, 0).add(new THREE.CylinderGeometry(0.3, 0.42, 0.1, 4).rotateY(Math.PI / 4).scale(1.15, 1, 0.55), '#f8f7f2', 0, 0.07, 0);
  k.box(0.12, 0.05, 0.01, '#2b3c42', 0, 0.02, 0.165);
  k.box(0.045, 0.6, 0.03, '#f1efe7', 0, 0.1, -0.04);
  k.add(new THREE.TorusGeometry(0.12, 0.02, 8, 24, Math.PI * 1.15), '#f8f7f2', 0.03, 0.74, -0.04, { rz: Math.PI * 0.62 });
  k.add(new THREE.CapsuleGeometry(0.018, 0.06, 4, 8), '#4e5f4a', 0.005, 0.735, -0.02).ball(0.017, '#4e5f4a', 0.005, 0.798, -0.02).rod(0.006, 0.006, 0.07, '#4e5f4a', 0.03, 0.75, -0.02, 6, { rz: -0.5 });
  k.box(0.4, 0.006, 0.1, '#7cc4e2', 0, 0.02, 0.2);
  return k.build();
}

/** Roda-gigante do Parque da Cidade. */
const ferris = () => alive((g) => {
  const k = new Kit();
  for (const z of [-0.07, 0.07]) for (const s of [-1, 1]) k.rod(0.008, 0.012, 0.4, '#f4f4f0', s * 0.085, -0.015, z, 8, { rz: s * 0.42 });
  k.box(0.34, 0.02, 0.24, '#d8553d', 0, 0).box(0.09, 0.08, 0.07, '#ffd35c', 0.17, 0.02, 0.1).box(0.11, 0.014, 0.09, '#2f74bf', 0.17, 0.1, 0.1);
  g.add(k.build());
  const w = new Kit();
  for (const z of [-0.045, 0.045]) {
    w.add(new THREE.TorusGeometry(0.27, 0.008, 6, 40), '#e8443a', 0, 0, z).add(new THREE.TorusGeometry(0.14, 0.005, 6, 30), '#ffd35c', 0, 0, z);
    for (let n = 0; n < 5; n++) w.add(new THREE.BoxGeometry(0.54, 0.006, 0.006), '#ffffff', 0, 0, z, { rz: (n * Math.PI) / 5 });
  }
  w.add(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 14), '#ffd35c', 0, 0, 0, { rx: Math.PI / 2 });
  const wheel = w.build();
  wheel.position.y = 0.36;
  g.add(wheel);
  const cabins = Array.from({ length: 10 }, (_, n) => {
    const c = new Kit().box(0.06, 0.035, 0.06, ['#2f74bf', '#ffd21f', '#2f9a55', '#e8443a', '#9450b0'][n % 5], 0, -0.06).box(0.066, 0.008, 0.066, '#ffffff', 0, -0.008).rod(0.003, 0.003, 0.05, '#ffffff', 0, -0.045, 0, 5).build();
    g.add(c);
    return c;
  });
  return (t) => {
    wheel.rotation.z = -t * 0.35;
    cabins.forEach((c, n) => {
      const a = -t * 0.35 + (n * TAU) / 10;
      c.position.set(Math.cos(a) * 0.27, 0.36 + Math.sin(a) * 0.27, 0);
      c.rotation.z = Math.sin(t * 2 + n) * 0.12;
    });
  };
});

/** Pedaço da outra margem, encostado na borda do miolo: o lado reto fica em x = 0. */
function headland(r: number, seed: number) {
  const half = (size: number) => {
    const s = new THREE.Shape();
    s.absellipse(0, 0, size * 0.75, size, Math.PI / 2, (Math.PI * 3) / 2, false, 0);
    return new THREE.ShapeGeometry(s, 24).rotateX(-Math.PI / 2);
  };
  const k = new Kit();
  k.add(half(r), '#f3e6c2', 0, 0.008).add(half(r * 0.84), '#a5c96c', 0, 0.011);
  for (const [x, z] of [[-0.2, 0.58], [-0.24, -0.52], [-0.12, -0.74]]) tree(k, x * r * 2, z * r, 0.44, seed ? 'verde' : 'ipe', seed);
  return k.build();
}

/** Ermida Dom Bosco: pirâmide de mármore com a cruz, de frente para o lago. */
const chapel = () => new Kit().box(0.26, 0.012, 0.26, '#e9e6dc', 0, 0.011).add(new THREE.ConeGeometry(0.15, 0.2, 4).rotateY(Math.PI / 4), '#fbfbf8', 0, 0.12).box(0.05, 0.07, 0.01, '#2b3c42', 0, 0.023, 0.1).rod(0.004, 0.004, 0.1, '#8f9ca1', 0, 0.21, 0, 6).box(0.045, 0.007, 0.007, '#8f9ca1', 0, 0.275, 0).build();

export function tvTower() {
  const g = new THREE.Group();
  for (let k = 0; k < 3; k++) {
    const leg = add(g, cyl(0.02, 0.045, 0.26, 8), concrete, Math.cos(k * 2.094) * 0.08, 0.12, Math.sin(k * 2.094) * 0.08);
    leg.rotation.set(-Math.sin(k * 2.094) * 0.4, 0, Math.cos(k * 2.094) * 0.4);
  }
  add(g, cyl(0.13, 0.13, 0.05, 3), concrete, 0, 0.27);
  add(g, cyl(0.022, 0.06, 0.46, 4), steel, 0, 0.52);
  add(g, cyl(0.007, 0.018, 0.3, 6), red, 0, 0.88);
  return g;
}

/** Onde fica o monte de cartas, no miolo. */
export const PILE = screen(0, 3.36);

/** Verso das cartas: metade dourada, da sorte, e metade cinza, do azar. */
function back() {
  const el = document.createElement('canvas');
  el.width = 256;
  el.height = 360;
  const c = el.getContext('2d')!;
  c.fillStyle = '#fbf7ec';
  c.fillRect(0, 0, 256, 360);
  c.save();
  c.beginPath();
  c.roundRect(14, 14, 228, 332, 16);
  c.clip();
  c.fillStyle = LUCK.good;
  c.fillRect(0, 0, 256, 360);
  c.fillStyle = LUCK.bad;
  c.beginPath();
  for (const [x, y] of [[256, 96], [256, 360], [0, 360], [0, 264]]) c.lineTo(x, y);
  c.fill();
  c.restore();
  c.strokeStyle = 'rgba(255,255,255,.75)';
  c.lineWidth = 4;
  c.beginPath();
  c.roundRect(26, 26, 204, 308, 10);
  c.stroke();
  c.fillStyle = '#fbf7ec';
  c.beginPath();
  c.arc(128, 180, 74, 0, 7);
  c.fill();
  c.save();
  c.translate(128, 180);
  c.scale(270, 270);
  icon(c, { kind: 'luck' } as Tile);
  c.restore();
  c.textAlign = 'center';
  c.font = `800 52px ${FONT}`;
  c.fillStyle = '#ffffff';
  c.fillText('SORTE', 128, 82);
  c.fillStyle = '#ffffff';
  c.fillText('AZAR', 128, 316);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** Uma carta deitada, com o verso para cima. */
function cardOf() {
  const paper = mat('#fbf7ec', 0.7);
  // A frente vira para a tela, longe da luz da sala: tem cor própria, sem sombra.
  const front = new THREE.MeshBasicMaterial({ color: '#fbf7ec', toneMapped: false });
  const m = new THREE.Mesh(new THREE.BoxGeometry(CARD.w, 0.014, CARD.h), [paper, paper, mat('#ffffff', 0.55, 0, { map: back() }), front, paper, paper]);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Água do lago, com ondas que correm devagar. */
function water() {
  const N = 128;
  const el = document.createElement('canvas');
  el.width = el.height = N;
  const c = el.getContext('2d')!;
  const img = c.createImageData(N, N);
  const f = (x: number, y: number) => Math.sin((x * 3 + y) * TAU) + Math.sin((x * 2 - y * 5) * TAU + 1) * 0.6 + Math.sin((x * 7 + y * 4) * TAU + 2) * 0.35 + Math.sin((y * 9 - x * 3) * TAU) * 0.25;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const e = 1 / N;
      const dx = (f(x / N + e, y / N) - f(x / N - e, y / N)) * 1.6;
      const dy = (f(x / N, y / N + e) - f(x / N, y / N - e)) * 1.6;
      const l = Math.hypot(dx, dy, 1);
      img.data.set([(-dx / l) * 127 + 128, (-dy / l) * 127 + 128, 127 / l + 128, 255], (y * N + x) * 4);
    }
  }
  c.putImageData(img, 0, 0);
  const waves = new THREE.CanvasTexture(el);
  waves.wrapS = waves.wrapT = THREE.RepeatWrapping;
  waves.repeat.set(0.55, 0.55);
  // Mesmo contorno da pintura, cortado no quadrado do miolo (|u| + |v| na tela).
  const line = new THREE.Path();
  shore({ beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: (x, y) => { line[line.curves.length ? 'lineTo' : 'moveTo'](x, y); }, bezierCurveTo: (...p) => { line.bezierCurveTo(...p); } });
  const edge = 4.93;
  const pts = line.getPoints(12).filter(({ y }) => y > -4).map((p) => {
    const over = (Math.abs(p.x) + Math.abs(p.y)) / edge;
    return over > 1 ? p.divideScalar(over) : p;
  });
  pts.push(new THREE.Vector2(0, -edge));
  const geo = new THREE.ShapeGeometry(new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.y)))).rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#2aa0dc', roughness: 0.12, metalness: 0.1, normalMap: waves, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 2.4, transparent: true, opacity: 0.72 }));
  m.rotation.y = Math.PI / 4;
  m.position.y = TOP + 0.004;
  m.receiveShadow = true;
  return { m, tick: (t: number) => waves.offset.set(t * 0.012, t * 0.02) };
}

/** Veleiro que cruza o braço do lago. */
function sailboat() {
  return new Kit().box(0.17, 0.028, 0.055, '#ffffff', 0, 0).box(0.12, 0.012, 0.04, '#a7683f', 0, 0.028).rod(0.004, 0.005, 0.22, '#8f9ca1', 0, 0.03, 0, 6)
    .add(new THREE.ExtrudeGeometry(new THREE.Shape([[0.006, 0.05], [0.085, 0.05], [0.006, 0.235]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.004, bevelEnabled: false }), '#e5402f')
    .add(new THREE.ExtrudeGeometry(new THREE.Shape([[-0.008, 0.05], [-0.07, 0.05], [-0.008, 0.2]].reverse().map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.004, bevelEnabled: false }), '#fff3d6').build();
}

export class Landmarks {
  readonly group = new THREE.Group();
  /** Carta de cima do monte: é ela que sai quando alguém tira. */
  readonly top = cardOf();
  private parts: (Living & { tile: number; joy: number })[] = [];
  private more: ((t: number) => void)[] = [];

  constructor() {
    const put = <T extends THREE.Object3D>(o: T, [x, z]: [number, number], turn: number, scale = 1) => {
      o.position.set(x, TOP, z);
      o.rotation.y = turn;
      o.scale.setScalar(scale);
      this.group.add(o);
      return o;
    };
    const face = Math.PI / 4;
    for (const [tile, make, dz, scale] of [[0, start, -0.42, 0.86], [8, office, -0.38, 0.8], [16, stadium, -0.4, 0.86], [24, station, -0.4, 0.75]] as const) {
      const it = make();
      put(it.group, at(tile, 0, dz), face, scale);
      this.parts.push({ ...it, tile, joy: 0 });
    }
    const lake = water();
    this.group.add(lake.m);
    // Península da Esplanada: Congresso à beira do lago, ministérios, Museu e Catedral.
    put(fuse(congress()), screen(0, -2.98), face, 0.9);
    put(ministries(), screen(0, -2.46), face);
    put(fuse(cathedral(white, mat('#3f9fc4', 0.2, 0.1))), screen(1.04, -1.98), face, 0.86);
    put(museum(), screen(-1.02, -2), face, 0.6);
    const pole = add(this.group, cyl(0.009, 0.016, 0.78, 8), white);
    const [px, pz] = screen(0.44, -3.3);
    pole.position.set(px, TOP + 0.39, pz);
    const flag = cloth(0.32, 0.21, (c) => {
      c.fillStyle = '#1d9a4b';
      c.fillRect(0, 0, 1, 1);
      c.fillStyle = '#ffd21f';
      c.beginPath();
      for (const [x, y] of [[0.5, 0.06], [0.92, 0.328], [0.5, 0.6], [0.08, 0.328]]) c.lineTo(x, y);
      c.fill();
      c.fillStyle = '#23408e';
      c.beginPath();
      c.arc(0.5, 0.328, 0.14, 0, 7);
      c.fill();
    });
    put(flag.o, [px, pz], face).position.y = TOP + 0.66;
    // A ponte sai da Asa e chega à outra margem; do lado oposto do lago, a Ermida.
    put(fuse(bridge()), screen(2.08, -1.78), face * 2, 0.74);
    put(headland(0.46, 0), screen(2.63, -2.31), face * 2);
    put(headland(0.36, 1), screen(-1.62, -3.32), Math.PI);
    put(chapel(), screen(-1.54, -3.22), face, 0.8);
    // Dois parques: a Torre e a roda-gigante de um lado, o Memorial do outro.
    put(fuse(tvTower()), screen(-2.2, 1.14), face, 0.78);
    const wheel = ferris();
    put(wheel.group, screen(-2.72, 1.34), face, 0.92);
    put(memorial(), screen(2.62, 1.26), face, 0.95);
    const boats = [put(sailboat(), screen(-3, -1.3), face), put(sailboat(), screen(3.3, -1.1), face)];
    this.more.push(lake.tick, (t) => wheel.tick(t, 0), (t) => flag.wave(t, 1.2), (t) => boats.forEach((boat, n) => {
      const side = n ? 1 : -1;
      const k = Math.sin(t * 0.16 + n * 2);
      const [x, z] = screen(side * (3.1 + k * (n ? 0.35 : 0.75)), -1.28 + k * (n ? 0.24 : 0.5));
      boat.position.set(x, TOP + 0.004 + Math.sin(t * 2 + n) * 0.004, z);
      boat.rotation.set(Math.sin(t * 1.4 + n) * 0.08, face - side * 0.6 + (Math.cos(t * 0.16 + n * 2) > 0 ? 0 : Math.PI), 0);
    }));

    // Ipês e arbustos do cerrado, longe de onde os dados caem.
    const green = new Kit();
    const spots: [number, number, number, 'ipe' | 'rosa' | 'verde'][] = [
      [-3.35, 1.12, 0.95, 'verde'], [-2.95, 1.62, 1, 'ipe'], [-1.78, 1.42, 0.9, 'verde'], [-2.3, 1.62, 0.8, 'rosa'],
      [3.38, 1.12, 1, 'rosa'], [2.95, 1.66, 0.95, 'verde'], [1.86, 1.3, 0.95, 'ipe'], [2.24, 1.64, 0.85, 'verde'],
      [-4.15, 0.36, 0.95, 'ipe'], [4.15, 0.36, 0.95, 'verde'], [-2, 2.5, 1.15, 'rosa'], [2, 2.5, 1.15, 'ipe'],
      [-1.25, 3.05, 1.2, 'ipe'], [1.25, 3.05, 1.2, 'verde'], [-0.72, 3.72, 1, 'verde'], [0.72, 3.72, 1, 'rosa'],
      [-0.86, -2.78, 0.75, 'verde'], [0.9, -2.8, 0.75, 'ipe'], [-1.36, -1.52, 0.8, 'ipe'], [2.24, -0.9, 0.7, 'verde'], [-2.24, -0.9, 0.7, 'verde']];
    spots.forEach(([u, v, s, kind], n) => { const [x, z] = screen(u, v); tree(green, x, z, s, kind, n); });
    const garden = green.build();
    garden.position.y = TOP;
    this.group.add(garden);

    for (let n = 0; n < 14; n++) {
      const c = n < 13 ? this.top.clone() : this.top;
      put(c, PILE, face + Math.sin(n * 4.7) * 0.08);
      c.position.y = TOP + 0.008 + n * 0.0145;
    }
  }

  /** Escreve na frente da carta de cima. */
  write(face: HTMLCanvasElement) {
    const front = (this.top.material as THREE.Material[])[3] as THREE.MeshBasicMaterial;
    front.map?.dispose();
    const map = new THREE.CanvasTexture(face);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    front.map = map;
    front.color.set('#ffffff');
    front.needsUpdate = true;
  }

  /** A maquete que fica num canto. */
  model(tile: number) {
    return this.parts.find((x) => x.tile === tile)!.group;
  }

  /** Anima as maquetes por mais tempo quando alguém chega nelas. */
  cheer(tile: number) {
    const p = this.parts.find((x) => x.tile === tile);
    if (p) p.joy = 1;
  }

  tick(t: number, dt: number) {
    for (const p of this.parts) {
      p.joy = Math.max(0, p.joy - dt / 3.5);
      p.tick(t, p.joy);
    }
    for (const f of this.more) f(t);
  }
}
