import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Cenário: a sala de estar de uma casa, com o tabuleiro na mesa de centro.
 * O tampo fica em y = 0. A câmera olha do canto +x +z, onde não há parede nem móvel.
 */
const FLOOR = -7.5;
const WALL = -36;

const std = (color: string, roughness = 0.85, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

function mesh(g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, cast = true) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = cast;
  o.receiveShadow = true;
  g.add(o);
  return o;
}
const box = (w: number, h: number, d: number, r = 0) => (r ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d));
const cyl = (a: number, b: number, h: number, n = 24) => new THREE.CylinderGeometry(a, b, h, n);
const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function canvasMap(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  if (repeat) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(...repeat);
  }
  return map;
}

/** Madeira com veios ao longo de x. */
export function wood(dark: string, mid: string, light: string, planks: number, repeat?: [number, number]) {
  const rnd = random(11);
  return canvasMap(1024, 1024, (c) => {
    c.fillStyle = mid;
    c.fillRect(0, 0, 1024, 1024);
    const ph = 1024 / planks;
    for (let p = 0; p < planks; p++) {
      c.save();
      c.beginPath();
      c.rect(0, p * ph, 1024, ph);
      c.clip();
      c.globalAlpha = 0.16 * rnd();
      c.fillStyle = rnd() > 0.5 ? dark : light;
      c.fillRect(0, p * ph, 1024, ph);
      for (let k = 0; k < 700 / planks; k++) {
        const y = p * ph + rnd() * ph;
        const amp = rnd() * 7;
        const f = 1 + Math.floor(rnd() * 3);
        c.globalAlpha = 0.04 + rnd() * 0.1;
        c.strokeStyle = rnd() > 0.4 ? dark : light;
        c.lineWidth = 0.6 + rnd() * 2;
        c.beginPath();
        for (let x = 0; x <= 1024; x += 32) c.lineTo(x, y + Math.sin((x / 1024) * f * Math.PI * 2 + k) * amp);
        c.stroke();
      }
      c.restore();
      if (planks > 1) {
        c.globalAlpha = 0.35;
        c.fillStyle = dark;
        c.fillRect(0, p * ph, 1024, 2);
      }
    }
  }, repeat);
}

function plant(h: number, seed: number) {
  const g = new THREE.Group();
  const rnd = random(seed);
  mesh(g, cyl(h * 0.16, h * 0.12, h * 0.3), std('#d9d2c4', 0.8), 0, h * 0.15);
  mesh(g, cyl(h * 0.145, h * 0.145, 0.1), std('#3b2c22'), 0, h * 0.29);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0.24, 0.28, 0.2, 0.75, 0, 1);
  shape.bezierCurveTo(-0.2, 0.75, -0.24, 0.28, 0, 0);
  const leaf = new THREE.ShapeGeometry(shape, 8);
  const p = leaf.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, -Math.abs(p.getX(i)) * 0.5 - p.getY(i) ** 2 * 0.45);
  leaf.computeVertexNormals();
  const n = 26;
  const leaves = new THREE.InstancedMesh(leaf, std('#ffffff', 0.7, 0, { side: THREE.DoubleSide }), n);
  const o = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t = i / n;
    o.position.set(0, h * 0.28 + t * h * 0.14, 0);
    o.rotation.set(-0.95 + t * 0.85, i * 2.4, 0, 'YXZ');
    o.scale.setScalar(h * (0.42 + rnd() * 0.24));
    o.updateMatrix();
    leaves.setMatrixAt(i, o.matrix);
    leaves.setColorAt(i, col.setHSL(0.32 + rnd() * 0.05, 0.3, 0.2 + rnd() * 0.11));
  }
  leaves.castShadow = true;
  g.add(leaves);
  return g;
}

/** Sofá de `w` de largura, de frente para +z. */
function sofa(w: number, seats: number, cloth: THREE.Material, foot: THREE.Material, pillows: string[]) {
  const g = new THREE.Group();
  const d = 14;
  mesh(g, box(w, 3, d, 0.6), cloth, 0, 3, 0);
  mesh(g, box(w, 9, 3.4, 1.1), cloth, 0, 7.6, -d / 2 + 1.7);
  for (const s of [-1, 1]) {
    mesh(g, box(2.8, 6.6, d, 0.9), cloth, s * (w / 2 - 1.4), 5, 0);
    for (const z of [-1, 1]) mesh(g, cyl(0.35, 0.25, 1.6, 12), foot, s * (w / 2 - 1.6), 0.8, z * (d / 2 - 1.4));
  }
  const inner = w - 5.6;
  for (let k = 0; k < seats; k++) {
    const x = -inner / 2 + (inner / seats) * (k + 0.5);
    mesh(g, box(inner / seats - 0.12, 2, d - 3.6, 0.7), cloth, x, 5.3, 1.6);
    mesh(g, box(inner / seats - 0.2, 5.6, 2.4, 1), cloth, x, 8.8, -d / 2 + 4.2).rotation.x = -0.16;
  }
  pillows.forEach((color, k) => {
    const p = mesh(g, box(5, 5, 1.7, 0.8), std(color, 0.95), (k % 2 ? 1 : -1) * (inner / 2 - 2.8 - Math.floor(k / 2) * 3.6), 8.7, 0.6);
    p.rotation.set(-0.3, (k % 2 ? -1 : 1) * 0.3, 0);
  });
  return g;
}

/** Quadro com moldura fina e uma composição abstrata, de frente para +z. */
function picture(w: number, h: number, frame: THREE.Material, draw: (c: CanvasRenderingContext2D) => void) {
  const g = new THREE.Group();
  mesh(g, box(w + 0.7, h + 0.7, 0.4), frame, 0, 0, 0.2);
  const map = canvasMap(256, Math.round((256 * h) / w), (c) => {
    c.fillStyle = '#efeae0';
    c.fillRect(0, 0, 256, 512);
    c.scale(256, 256);
    draw(c);
  });
  mesh(g, new THREE.PlaneGeometry(w, h), std('#ffffff', 0.9, 0, { map }), 0, 0, 0.42, false);
  return g;
}

export function buildLiving() {
  const all = new THREE.Group();
  const put = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, turn = 0) => {
    o.position.set(x, y, z);
    o.rotation.y = turn;
    all.add(o);
    return o;
  };
  const walnut = std('#ffffff', 0.62, 0, { map: wood('#7a4c28', '#b98350', '#d9a874', 5) });
  const darkWood = std('#4a3527', 0.6);
  const oak = std('#a9825c', 0.7);
  const metal = std('#2d2f30', 0.5, 0.5);
  const brass = std('#a98a55', 0.4, 0.6);
  const plaster = std('#d8d1c4', 0.95);

  // Piso, paredes e rodapé. As paredes não fazem sombra: a luz vem de trás delas.
  mesh(all, new THREE.PlaneGeometry(150, 150).rotateX(-Math.PI / 2), std('#ffffff', 0.7, 0, { map: wood('#6d5038', '#a58362', '#c4a480', 9, [3, 3]) }), 38, FLOOR, 38, false);
  mesh(all, box(150, 52, 1), plaster, 38, FLOOR + 26, WALL - 0.5, false);
  mesh(all, box(1, 52, 150), std('#8f9a94', 0.95), WALL - 0.5, FLOOR + 26, 38, false);
  const white = std('#f1ede4', 0.8);
  mesh(all, box(150, 1.5, 0.3), white, 38, FLOOR + 0.75, WALL + 0.15, false);
  mesh(all, box(0.3, 1.5, 150), white, WALL + 0.15, FLOOR + 0.75, 38, false);

  // Tapete claro, de borda lisa
  const weave = canvasMap(256, 256, (c) => {
    const rnd = random(3);
    c.fillStyle = '#cfc6b6';
    c.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 9000; k++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(90,75,55,.12)';
      c.fillRect(rnd() * 256, rnd() * 256, 3, 1);
    }
  }, [6, 6]);
  mesh(all, box(58, 0.3, 50), std('#8a8172', 1), 0, FLOOR + 0.1, 0, false);
  mesh(all, box(56, 0.3, 48), std('#ffffff', 1, 0, { map: weave }), 0, FLOOR + 0.16, 0, false);

  // Mesa de centro: tampo largo, prateleira embaixo
  mesh(all, box(27, 1, 27, 0.25), walnut, 0, -0.5, 0);
  mesh(all, box(23, 0.5, 23), darkWood, 0, -5.4, 0);
  for (const x of [-11.6, 11.6]) for (const z of [-11.6, 11.6]) mesh(all, box(1.1, 6.6, 1.1), darkWood, x, -4.2, z);

  // Sofá encostado na parede da esquerda, poltrona perto da janela
  put(sofa(38, 3, std('#6f7a80', 0.95), darkWood, ['#b5683f', '#d9cdb8']), WALL + 7.6, FLOOR, -9, Math.PI / 2);
  put(sofa(16, 1, std('#8c6a4e', 0.8), darkWood, []), 9, FLOOR, -26, -0.35);

  // Janela com cortina de linho
  const view = canvasMap(8, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#a9c8dc');
    g.addColorStop(0.62, '#e6edec');
    g.addColorStop(0.68, '#a8b796');
    g.addColorStop(1, '#8da07a');
    c.fillStyle = g;
    c.fillRect(0, 0, 8, 256);
  });
  const [wx, wy] = [-11, 11];
  mesh(all, new THREE.PlaneGeometry(22, 20), new THREE.MeshBasicMaterial({ map: view }), wx, wy, WALL + 0.05, false);
  for (const x of [-11, 0, 11]) mesh(all, box(0.7, 20.7, 0.7), white, wx + x, wy, WALL + 0.35, false);
  for (const y of [-10, 10]) mesh(all, box(22.7, 0.7, 0.7), white, wx, wy + y, WALL + 0.35, false);
  mesh(all, cyl(0.22, 0.22, 36, 12).rotateZ(Math.PI / 2), metal, wx, 23.5, WALL + 1.8, false);
  const linen = std('#e6dfd0', 0.95, 0, { side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(7, 30.4, 70, 1);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) p.setZ(k, Math.sin(p.getX(k) * 5.4) * 0.5);
    geo.computeVertexNormals();
    mesh(all, geo, linen, wx + s * 13.2, 8.2, WALL + 1.8, false);
  }

  // Estante com livros e alguns objetos
  const shelf = new THREE.Group();
  for (const x of [-7, 7]) mesh(shelf, box(0.6, 34, 5), oak, x, 17, 0);
  mesh(shelf, box(14, 34, 0.3), std('#8f6d4c', 0.8), 0, 17, -2.4);
  for (let k = 0; k < 5; k++) mesh(shelf, box(14, 0.6, 5), oak, 0, 1.4 + k * 8, 0);
  const rnd = random(29);
  const covers = ['#4d5b66', '#8a4f3a', '#c9b99a', '#5f6f5c', '#30383d', '#a98a55', '#e2dccf'].map((c) => std(c, 0.85));
  for (const [row, from, n] of [[0, -6.3, 9], [1, -1, 8], [2, -6.3, 7], [3, 1.4, 6]]) {
    let x = from;
    for (let k = 0; k < n; k++) {
      const w = 0.55 + rnd() * 0.5;
      const h = 4.2 + rnd() * 1.6;
      mesh(shelf, box(w, h, 3.4), covers[Math.floor(rnd() * covers.length)], x + w / 2, 1.7 + row * 8 + h / 2, -0.3, false);
      x += w + 0.04;
    }
  }
  const vase = [[0, 0], [1, 0], [1.4, 1.2], [1.1, 2.6], [0.5, 3.4], [0.6, 3.9]].map(([a, b]) => new THREE.Vector2(a, b));
  mesh(shelf, new THREE.LatheGeometry(vase, 28), std('#7d8d86', 0.5, 0, { side: THREE.DoubleSide }), -4, 9.7, 0.2);
  mesh(shelf, new THREE.LatheGeometry(vase, 28), std('#d3c8b4', 0.7, 0, { side: THREE.DoubleSide }), 4, 17.7, 0.2);
  mesh(shelf, new THREE.SphereGeometry(1.5, 28, 20), brass, -3.6, 27.2, 0);
  put(shelf, 25.5, FLOOR, WALL + 2.9);

  // Quadros sobre o sofá
  const frame = std('#2f2822', 0.6);
  const art: [number, number, number, number, (c: CanvasRenderingContext2D) => void][] = [
    [9, 12, 12, -17, (c) => {
      c.fillStyle = '#b5683f';
      c.beginPath();
      c.arc(0.5, 0.46, 0.24, 0, 7);
      c.fill();
      c.fillStyle = '#4d5b66';
      c.fillRect(0.12, 0.78, 0.76, 0.06);
      c.fillStyle = '#8fa39a';
      c.fillRect(0.12, 0.9, 0.5, 0.06);
    }],
    [9, 12, 12, -4, (c) => {
      // Arcos, à maneira dos palácios da cidade.
      c.fillStyle = '#5f6f5c';
      for (const x of [0.14, 0.4, 0.66]) {
        c.beginPath();
        c.moveTo(x, 1.1);
        c.quadraticCurveTo(x + 0.02, 0.35, x + 0.2, 0.25);
        c.quadraticCurveTo(x + 0.14, 0.6, x + 0.2, 1.1);
        c.fill();
      }
    }],
  ];
  for (const [w, h, y, z, draw] of art) put(picture(w, h, frame, draw), WALL, y, z, Math.PI / 2);

  // Luminária de pé no canto e planta ao lado da poltrona
  const lamp = new THREE.Group();
  mesh(lamp, cyl(2.2, 2.4, 0.5, 32), metal, 0, 0.25);
  mesh(lamp, cyl(0.2, 0.2, 25, 12), metal, 0, 12.7);
  mesh(lamp, cyl(2.6, 3.8, 5, 32), std('#f3e6cc', 0.9, 0, { emissive: '#ffd9a0', emissiveIntensity: 0.45, side: THREE.DoubleSide }), 0, 26, 0, false);
  put(lamp, -30, FLOOR, -31);
  put(plant(19, 7), 17.2, FLOOR, -31.5);
  return all;
}
