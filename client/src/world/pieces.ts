import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PLAYER } from '../theme.ts';
import { cathedral, tvTower } from './landmarks.ts';

const std = (color: string, roughness = 0.4, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

const pale = () => std('#f6f7f6', 0.4);

function add(g: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

/** Peões que olham sempre para a câmera, porque a graça está na frente deles. */
const POSED = [3, 5, 9, 11];
export const facing = (kind: number, heading: number) => (POSED.includes(kind) ? Math.PI * 0.68 : heading);

let stamp: THREE.CanvasTexture | null = null;
/** R$ carimbado no saco. */
function cifra() {
  if (stamp) return stamp;
  const el = document.createElement('canvas');
  el.width = el.height = 128;
  const c = el.getContext('2d')!;
  c.font = '800 84px "Archivo Variable", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#2f4a36';
  c.fillText('R$', 64, 68);
  stamp = new THREE.CanvasTexture(el);
  stamp.colorSpace = THREE.SRGBColorSpace;
  return stamp;
}

/**
 * O "Chifrudo": monumento Solarius, de Ange Falchi, na BR-040. Contorno traçado de uma foto,
 * em pontos dela (y para baixo). Peças que se encostam formam o desenho vazado.
 */
const CHIFRUDO: { line: number[][]; hole?: number[][] }[] = [
  // Chifre e a volta de trás da cabeça
  { line: [[245, 30], [256, 180], [295, 260], [372, 325], [492, 318], [500, 376], [370, 383], [290, 320], [250, 240], [240, 150]] },
  { line: [[488, 322], [565, 225], [692, 318], [640, 356], [574, 290], [550, 325], [580, 402], [520, 432]] },
  // Cabeça com o olho vazado, e a lâmina que desce dela
  { line: [[498, 450], [700, 328], [885, 205], [930, 235], [936, 290], [915, 342], [860, 350], [790, 328], [640, 412], [560, 472]], hole: [[842, 290], [872, 266], [894, 276], [884, 298], [856, 304]] },
  { line: [[860, 335], [918, 330], [950, 430], [973, 600], [970, 740], [930, 650], [885, 540], [862, 430]] },
  { line: [[728, 322], [782, 330], [782, 465], [700, 525], [668, 500], [622, 420], [645, 404], [700, 468], [728, 455]] },
  // Tronco inclinado, com a ponta no peito
  { line: [[498, 450], [622, 420], [652, 560], [690, 655], [748, 645], [722, 700], [735, 750], [800, 880], [830, 950], [815, 1070], [755, 1083], [718, 990], [620, 740], [558, 600]] },
  // Braço da frente e perna dobrada
  { line: [[645, 552], [760, 533], [815, 560], [880, 650], [915, 780], [905, 840], [850, 878], [700, 880], [690, 745], [780, 757], [805, 720], [795, 640], [750, 595], [665, 622]] },
  { line: [[790, 945], [900, 925], [1140, 868], [1162, 890], [1175, 1083], [1112, 1083], [1085, 960], [830, 1070], [760, 1083]] },
  // Braço de trás com as duas pontas, e a perna de trás
  { line: [[345, 540], [370, 522], [470, 530], [525, 508], [556, 592], [430, 580], [425, 640], [500, 640], [545, 680], [560, 740], [620, 800], [660, 890], [640, 920], [490, 915], [440, 840], [400, 720]], hole: [[455, 702], [492, 680], [506, 740], [532, 800], [526, 856], [488, 785]] },
  { line: [[372, 618], [275, 698], [388, 692]] },
  { line: [[398, 700], [312, 798], [418, 782]] },
  { line: [[540, 704], [592, 670], [634, 786], [585, 800]] },
  { line: [[440, 845], [490, 912], [402, 1000], [382, 1083], [325, 1083], [318, 1000]] },
];

/** Peões de Brasília, na ordem de PIECE. A frente aponta para -x; `seat` dá a cor da base. */
export function piece(kind: number, seat: number): THREE.Group {
  const g = new THREE.Group();
  const p = kind;
  const body = std(PLAYER[seat], 0.35);
  const dark = std('#1d272b', 0.4);
  add(g, new THREE.CylinderGeometry(0.23, 0.25, 0.06, 36), body, 0, 0.03);
  if (p === 0) {
    const paint = std('#f2b20c', 0.35);
    // Brasília: capô curto, traseira inclinada, quatro faróis.
    const side = new THREE.Shape([[-0.27, 0.05], [-0.28, 0.13], [-0.265, 0.165], [-0.13, 0.185], [-0.075, 0.29], [0.11, 0.29], [0.245, 0.17], [0.265, 0.12], [0.26, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)));
    const shell = add(g, new THREE.ExtrudeGeometry(side, { depth: 0.2, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.018, bevelSegments: 3 }), paint, 0, 0.06, -0.1);
    shell.position.y = 0.055;
    const glass = std('#22363f', 0.12, 0.3);
    const pane = new THREE.Shape([[-0.095, 0.195], [-0.06, 0.272], [0.01, 0.272], [0.01, 0.195]].map(([x, y]) => new THREE.Vector2(x, y)));
    const rear = new THREE.Shape([[0.03, 0.195], [0.03, 0.272], [0.1, 0.272], [0.185, 0.195]].map(([x, y]) => new THREE.Vector2(x, y)));
    for (const z of [-0.121, 0.119]) {
      for (const sh of [pane, rear]) add(g, new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: false }), glass, 0, 0.055, z);
    }
    const shield = add(g, new THREE.BoxGeometry(0.006, 0.1, 0.17), glass, -0.117, 0.293);
    shield.rotation.z = -0.48;
    const back = add(g, new THREE.BoxGeometry(0.006, 0.14, 0.16), glass, 0.193, 0.292);
    back.rotation.z = 0.84;
    const chrome = std('#dfe5e7', 0.2, 0.8);
    for (const x of [-0.295, 0.28]) add(g, new THREE.BoxGeometry(0.02, 0.028, 0.23), chrome, x, 0.125);
    for (const z of [-0.085, -0.045, 0.045, 0.085]) add(g, new THREE.CylinderGeometry(0.018, 0.018, 0.02, 14).rotateZ(Math.PI / 2), pale(), -0.292, 0.185, z);
    for (const x of [-0.17, 0.16]) for (const z of [-0.112, 0.112]) {
      add(g, new THREE.CylinderGeometry(0.055, 0.055, 0.04, 20).rotateX(Math.PI / 2), dark, x, 0.112, z);
      add(g, new THREE.CylinderGeometry(0.026, 0.026, 0.046, 14).rotateX(Math.PI / 2), chrome, x, 0.112, z);
    }
  } else if (p === 1) {
    // Lobo-guará: pernas pretas compridas, orelhas grandes, crina escura e ponta do rabo branca.
    const fur = std('#d2692b', 0.9);
    const black = std('#2a1d18', 0.85);
    const cream = std('#f6e6cf', 0.9);
    const trunk = add(g, new THREE.CapsuleGeometry(0.082, 0.2, 6, 16).rotateZ(Math.PI / 2), fur, 0.04, 0.37);
    trunk.scale.set(1, 1.05, 0.85);
    for (const x of [-0.075, 0.155]) for (const z of [-0.045, 0.045]) add(g, new THREE.CylinderGeometry(0.023, 0.017, 0.3, 10), black, x, 0.2, z);
    const neck = add(g, new THREE.CylinderGeometry(0.052, 0.075, 0.2, 14), fur, -0.115, 0.46);
    neck.rotation.z = 0.5;
    const mane = add(g, new THREE.CapsuleGeometry(0.026, 0.17, 4, 10), black, -0.05, 0.485);
    mane.rotation.z = 0.62;
    const head = add(g, new THREE.SphereGeometry(0.075, 20, 16), fur, -0.17, 0.565);
    head.scale.set(1.12, 0.9, 0.9);
    const muzzle = add(g, new THREE.CylinderGeometry(0.02, 0.046, 0.12, 14).rotateZ(Math.PI / 2), fur, -0.265, 0.548);
    muzzle.scale.y = 0.9;
    add(g, new THREE.SphereGeometry(0.019, 10, 8), black, -0.328, 0.553);
    add(g, new THREE.SphereGeometry(0.05, 14, 10), cream, -0.17, 0.51).scale.set(1, 0.7, 0.8);
    for (const z of [-0.05, 0.05]) {
      const ear = add(g, new THREE.ConeGeometry(0.042, 0.14, 12), fur, -0.14, 0.67, z);
      ear.rotation.x = z * 5;
      ear.scale.x = 0.55;
      const inner = add(g, new THREE.ConeGeometry(0.026, 0.1, 10), cream, -0.157, 0.662, z);
      inner.rotation.x = z * 5;
      inner.scale.x = 0.4;
      add(g, new THREE.SphereGeometry(0.011, 8, 6), black, -0.232, 0.588, z * 0.8);
    }
    const tail = add(g, new THREE.CapsuleGeometry(0.036, 0.13, 5, 12), fur, 0.225, 0.33);
    tail.rotation.z = 0.5;
    add(g, new THREE.SphereGeometry(0.037, 12, 10), cream, 0.268, 0.245);
    // Lenço na cor do jogador
    const scarf = add(g, new THREE.TorusGeometry(0.066, 0.02, 8, 24), body, -0.13, 0.475);
    scarf.rotation.set(Math.PI / 2, 0.5, 0, 'ZYX');
  } else if (p === 2) {
    const fur = std('#9a6a42', 0.9);
    const snout = std('#7c5232', 0.9);
    const trunk = add(g, new THREE.SphereGeometry(0.15, 24, 18), fur, 0.04, 0.24);
    trunk.scale.set(1.35, 0.95, 0.88);
    const head = add(g, new RoundedBoxGeometry(0.19, 0.14, 0.13, 4, 0.05), fur, -0.17, 0.35);
    head.rotation.z = 0.12;
    add(g, new RoundedBoxGeometry(0.06, 0.11, 0.115, 3, 0.025), snout, -0.255, 0.335);
    for (const z of [-0.05, 0.05]) {
      add(g, new THREE.SphereGeometry(0.024, 10, 8), snout, -0.095, 0.425, z);
      add(g, new THREE.SphereGeometry(0.011, 8, 6), dark, -0.185, 0.39, z * 1.28);
      for (const x of [-0.07, 0.15]) add(g, new THREE.CylinderGeometry(0.03, 0.026, 0.12, 10), snout, x, 0.11, z * 1.4);
    }
    // Lenço na cor do jogador
    const scarf = add(g, new THREE.TorusGeometry(0.088, 0.024, 8, 24), body, -0.09, 0.305);
    scarf.rotation.set(0, Math.PI / 2, 0.5, 'YXZ');
  } else if (p === 3) {
    // Político de anedota: terno, topete, mala e notas saindo dos bolsos.
    const suit = std('#26364a', 0.7);
    const skin = std('#d9a27a', 0.8);
    const cash = std('#6dbb84', 0.8);
    const band = std('#f3f6ee', 0.8);
    for (const z of [-0.055, 0.055]) {
      add(g, new THREE.CylinderGeometry(0.045, 0.04, 0.2, 14), suit, 0, 0.17, z);
      add(g, new RoundedBoxGeometry(0.12, 0.045, 0.07, 3, 0.018), dark, -0.022, 0.08, z);
    }
    // Paletó aberto sobre a barriga
    add(g, new THREE.CylinderGeometry(0.092, 0.135, 0.27, 24), suit, 0, 0.375);
    add(g, new THREE.SphereGeometry(0.094, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2), suit, 0, 0.505).scale.y = 0.45;
    add(g, new THREE.SphereGeometry(0.1, 22, 18), pale(), -0.06, 0.385).scale.set(0.85, 1.25, 0.72);
    const tie = add(g, new THREE.BoxGeometry(0.014, 0.17, 0.04), body, -0.147, 0.4);
    tie.rotation.z = -0.08;
    add(g, new THREE.SphereGeometry(0.084, 24, 18), skin, -0.005, 0.625).scale.y = 1.08;
    // Cabelo penteado para trás, sorriso e nariz
    const hair = add(g, new THREE.SphereGeometry(0.09, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.46), std('#4a4f55', 0.6), 0.012, 0.64);
    hair.rotation.z = -0.35;
    add(g, new THREE.SphereGeometry(0.02, 10, 8), skin, -0.092, 0.622);
    add(g, new THREE.BoxGeometry(0.014, 0.016, 0.056), pale(), -0.077, 0.588);
    for (const z of [-0.03, 0.03]) add(g, new THREE.SphereGeometry(0.0105, 8, 6), dark, -0.081, 0.646, z);
    // Um braço acena, o outro segura a mala
    const wave = add(g, new THREE.CapsuleGeometry(0.03, 0.17, 4, 10), suit, -0.02, 0.56, 0.165);
    wave.rotation.x = 0.55;
    add(g, new THREE.SphereGeometry(0.034, 12, 10), skin, -0.02, 0.675, 0.235);
    const hold = add(g, new THREE.CapsuleGeometry(0.03, 0.19, 4, 10), suit, 0, 0.385, -0.16);
    hold.rotation.x = 0.28;
    add(g, new THREE.SphereGeometry(0.03, 12, 10), skin, 0, 0.265, -0.2);
    add(g, new RoundedBoxGeometry(0.2, 0.13, 0.055, 3, 0.014), std('#6b4128', 0.5), 0, 0.17, -0.21);
    // Notas: maço em cada bolso, leque no paletó e uma que escapou da mala
    const note = (x: number, y: number, z: number, rx: number, rz: number) => {
      const n = new THREE.Group();
      add(n, new THREE.BoxGeometry(0.075, 0.13, 0.007), cash);
      add(n, new THREE.CylinderGeometry(0.022, 0.022, 0.009, 14).rotateX(Math.PI / 2), band);
      n.position.set(x, y, z);
      n.rotation.set(rx, 0, rz);
      g.add(n);
    };
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) note(-0.075 + k * 0.045, 0.335 + (k % 2) * 0.022, s * (0.128 + (k % 2) * 0.012), s * 0.42, 0.42 - k * 0.27);
    for (let k = 0; k < 3; k++) note(-0.1 + k * 0.022, 0.5 + k * 0.01, 0.075, 0.25, 0.55 - k * 0.4);
    note(0.06, 0.25, -0.205, 0, -0.4);
    note(-0.17, 0.066, 0.1, Math.PI / 2, 0.5);
  } else if (p === 4) {
    // Ema: pernas e pescoço compridos, corpo de penas em camadas, sem cauda aparente.
    const plume = [std('#8d8378', 0.95), std('#756b61', 0.95), std('#a59b8f', 0.95)];
    const leg = std('#a99a7c', 0.8);
    for (const z of [-0.05, 0.05]) {
      add(g, new THREE.CylinderGeometry(0.014, 0.012, 0.26, 8), leg, 0.02, 0.19, z);
      add(g, new THREE.CapsuleGeometry(0.034, 0.07, 4, 10), plume[1], 0.03, 0.32, z);
      for (const t of [-0.35, 0, 0.35]) {
        const toe = add(g, new THREE.CapsuleGeometry(0.009, 0.05, 3, 6).rotateZ(Math.PI / 2), leg, -0.012, 0.07, z + t * 0.05);
        toe.rotation.y = t;
      }
    }
    const trunk = add(g, new THREE.SphereGeometry(0.14, 24, 18), plume[0], 0.05, 0.43);
    trunk.scale.set(1.25, 0.88, 0.95);
    for (let k = 0; k < 18; k++) {
      const x = -0.05 + (k % 6) * 0.05;
      const s = k % 2 ? 1 : -1;
      const f = add(g, new THREE.SphereGeometry(0.06, 10, 8), plume[k % 3], x, 0.5 - Math.floor(k / 6) * 0.05, s * (0.055 + Math.floor(k / 6) * 0.035));
      f.scale.set(1.5, 0.45, 0.7);
      f.rotation.z = -0.35;
    }
    const neck = new THREE.CatmullRomCurve3([[-0.09, 0.45], [-0.17, 0.52], [-0.15, 0.64], [-0.17, 0.76]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
    add(g, new THREE.TubeGeometry(neck, 18, 0.028, 10), plume[2]);
    add(g, new THREE.SphereGeometry(0.044, 16, 12), plume[1], -0.178, 0.775).scale.set(1.2, 0.9, 0.85);
    add(g, new THREE.ConeGeometry(0.02, 0.085, 10).rotateZ(Math.PI / 2), std('#c9a65a', 0.6), -0.255, 0.768).scale.y = 0.7;
    for (const z of [-0.034, 0.034]) add(g, new THREE.SphereGeometry(0.011, 8, 6), dark, -0.196, 0.787, z);
    const scarf = add(g, new THREE.TorusGeometry(0.034, 0.014, 8, 20).rotateX(Math.PI / 2), body, -0.152, 0.62);
    scarf.rotation.z = 0.15;
  } else if (p === 5) {
    // Peba bandido: tatu de óculos juliet, lenço na cara, regata, bermudão abaixo do joelho e
    // sandália de solado alto, com o saco do furto nas costas e um pé de cabra na mão.
    const shell = std('#5d4836', 0.8);
    const seam = std('#3e2f23', 0.85);
    const fur = std('#a77f5a', 0.85);
    const cloth = std('#262b30', 0.85);
    const gold = std('#f0b81e', 0.25, 0.7);
    const metal = std('#aeb8bd', 0.18, 0.85);
    // Casco nas costas
    const back = add(g, new THREE.SphereGeometry(0.13, 28, 20), shell, 0.05, 0.42);
    back.scale.set(0.8, 1.2, 0.95);
    for (let k = 0; k < 5; k++) {
      const y = -0.09 + k * 0.045;
      add(g, new THREE.TorusGeometry(Math.sqrt(1 - (y / 0.156) ** 2) * 0.128, 0.007, 6, 36).rotateX(Math.PI / 2), seam, 0.052, 0.42 + y).scale.set(0.82, 1, 0.96);
    }
    // Peito largo, cintura fina, regata cavada com a cor do jogador na barra
    add(g, new THREE.CylinderGeometry(0.112, 0.084, 0.2, 24), pale(), -0.015, 0.41).scale.x = 0.74;
    add(g, new THREE.CylinderGeometry(0.09, 0.09, 0.022, 24), body, -0.015, 0.325).scale.x = 0.78;
    add(g, new THREE.CapsuleGeometry(0.05, 0.15, 6, 14).rotateX(Math.PI / 2), fur, -0.012, 0.512).scale.x = 0.95;
    for (const z of [-0.055, 0.055]) add(g, new THREE.TorusGeometry(0.052, 0.012, 8, 20, Math.PI), pale(), -0.012, 0.51, z);
    // Bermudão escuro e largo, abaixo do joelho, com listra lateral
    add(g, new THREE.CylinderGeometry(0.096, 0.116, 0.07, 24), cloth, -0.01, 0.29).scale.x = 0.92;
    for (const z of [-0.064, 0.064]) {
      add(g, new THREE.CylinderGeometry(0.058, 0.068, 0.115, 16), cloth, -0.012, 0.22, z);
      add(g, new THREE.BoxGeometry(0.026, 0.115, 0.012), body, -0.012, 0.22, z * 1.94).rotation.x = z < 0 ? 0.087 : -0.087;
      add(g, new THREE.CylinderGeometry(0.069, 0.069, 0.012, 16), body, -0.012, 0.166, z);
      add(g, new THREE.CylinderGeometry(0.026, 0.021, 0.09, 10), fur, -0.012, 0.13, z);
      // Sandália: solado grosso em duas cores e tira larga
      add(g, new RoundedBoxGeometry(0.15, 0.026, 0.076, 2, 0.009), dark, -0.04, 0.073, z);
      add(g, new RoundedBoxGeometry(0.146, 0.014, 0.072, 2, 0.006), body, -0.04, 0.092, z);
      add(g, new THREE.SphereGeometry(0.031, 10, 8), fur, -0.055, 0.104, z).scale.set(1.4, 0.55, 0.88);
      add(g, new THREE.TorusGeometry(0.034, 0.011, 8, 16, Math.PI).rotateY(Math.PI / 2), dark, -0.06, 0.094, z).scale.x = 2;
    }
    const tail = add(g, new THREE.ConeGeometry(0.026, 0.18, 10), seam, 0.16, 0.2);
    tail.rotation.z = -2.1;
    // Cabeça baixa, encarando
    const head = new THREE.Group();
    head.position.set(-0.035, 0.625, 0);
    head.rotation.z = 0.1;
    g.add(head);
    add(head, new THREE.SphereGeometry(0.078, 20, 16), fur, 0, 0);
    for (const z of [-0.062, 0.062]) {
      const ear = add(head, new THREE.ConeGeometry(0.024, 0.1, 10), shell, 0.035, 0.085, z);
      ear.rotation.x = z * 7;
    }
    // Lenço de assalto sobre o focinho, com ponta na frente e nó atrás
    const muzzle = add(head, new THREE.CylinderGeometry(0.034, 0.07, 0.1, 18).rotateZ(Math.PI / 2), cloth, -0.085, -0.026);
    muzzle.scale.y = 0.92;
    add(head, new THREE.SphereGeometry(0.0345, 14, 10), cloth, -0.134, -0.026);
    add(head, new THREE.TorusGeometry(0.076, 0.016, 8, 28).rotateX(Math.PI / 2), cloth, 0, -0.012);
    const drape = add(head, new THREE.ConeGeometry(0.068, 0.105, 3).rotateX(Math.PI), cloth, -0.082, -0.098);
    drape.scale.x = 0.55;
    for (const [x, y, z] of [[-0.082, -0.05, 0.051], [-0.082, -0.05, -0.051], [-0.12, -0.056, 0.026], [-0.12, -0.056, -0.026]]) {
      add(head, new THREE.SphereGeometry(0.0065, 8, 6), pale(), x, y, z);
    }
    for (const s of [-1, 1]) {
      const knot = add(head, new THREE.ConeGeometry(0.022, 0.07, 8), cloth, 0.095, -0.035, s * 0.02);
      knot.rotation.set(s * 0.5, 0, 0.6);
    }
    // Boné na cor do jogador, virado para trás
    add(head, new THREE.SphereGeometry(0.084, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), body, 0.006, 0.026).scale.y = 0.82;
    add(head, new THREE.CylinderGeometry(0.07, 0.07, 0.012, 24), body, 0.09, 0.03).scale.x = 1.1;
    // Óculos juliet: lentes hexagonais espelhadas em armação de metal
    const lens = std('#d8431a', 0.05, 0.6);
    for (const z of [-0.04, 0.04]) {
      for (const [r, d, m, x] of [[0.044, 0.014, metal, -0.078], [0.035, 0.018, lens, -0.08]] as const) {
        const l = add(head, new THREE.CylinderGeometry(r, r, d, 6).rotateZ(Math.PI / 2), m, x, 0.026, z);
        l.scale.y = 0.66;
        l.rotation.set(z * -5, z * 7, 0);
      }
      add(head, new THREE.BoxGeometry(0.1, 0.014, 0.008), metal, -0.02, 0.032, z * 2.05);
    }
    add(head, new THREE.BoxGeometry(0.012, 0.012, 0.03), metal, -0.088, 0.03);
    // Corrente grossa com medalhão
    const chain = add(g, new THREE.TorusGeometry(0.066, 0.011, 8, 28), gold, -0.055, 0.485);
    chain.rotation.set(Math.PI / 2, 0.85, 0, 'ZYX');
    add(g, new THREE.CylinderGeometry(0.027, 0.027, 0.014, 18).rotateZ(Math.PI / 2), gold, -0.106, 0.42);
    // Um braço caído com o pé de cabra, o outro segura a boca do saco no ombro
    const limb = (from: number[], to: number[], r: number) => {
      const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
      const m = add(g, new THREE.CapsuleGeometry(r, a.distanceTo(b), 4, 10), fur);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    };
    limb([-0.01, 0.51, 0.115], [-0.02, 0.41, 0.175], 0.028);
    limb([-0.02, 0.41, 0.175], [-0.085, 0.335, 0.175], 0.024);
    add(g, new THREE.SphereGeometry(0.031, 12, 10), fur, -0.095, 0.325, 0.175);
    const bar = new THREE.Group();
    add(bar, new THREE.CylinderGeometry(0.011, 0.011, 0.3, 10), metal, 0, 0);
    add(bar, new THREE.TorusGeometry(0.034, 0.011, 8, 16, Math.PI), metal, -0.034, 0.15);
    add(bar, new THREE.ConeGeometry(0.013, 0.045, 8).rotateX(Math.PI), metal, -0.068, 0.13);
    bar.position.set(-0.11, 0.37, 0.175);
    bar.rotation.z = 0.35;
    g.add(bar);
    limb([-0.01, 0.51, -0.115], [-0.075, 0.47, -0.185], 0.028);
    limb([-0.075, 0.47, -0.185], [-0.045, 0.57, -0.15], 0.024);
    add(g, new THREE.SphereGeometry(0.031, 12, 10), fur, -0.04, 0.585, -0.145);
    // Saco de dinheiro
    const sack = new THREE.Group();
    const jute = std('#cdb68c', 0.95);
    add(sack, new THREE.SphereGeometry(0.135, 24, 18), jute, 0, 0).scale.set(0.9, 1.05, 1);
    add(sack, new THREE.ConeGeometry(0.075, 0.12, 16), jute, -0.03, 0.15);
    add(sack, new THREE.TorusGeometry(0.03, 0.011, 8, 18).rotateX(Math.PI / 2), body, -0.035, 0.18);
    add(sack, new THREE.ConeGeometry(0.05, 0.05, 12).rotateX(Math.PI), jute, -0.038, 0.21);
    const seal = add(sack, new THREE.CircleGeometry(0.062, 24), new THREE.MeshStandardMaterial({ map: cifra(), transparent: true, roughness: 0.95 }), -0.124, 0.0, 0.012);
    seal.rotation.y = -Math.PI / 2 + 0.08;
    sack.position.set(0.075, 0.42, -0.235);
    sack.rotation.x = -0.12;
    g.add(sack);
  } else if (p === 6) {
    const c = cathedral(std('#f7f7f3', 0.5), std(PLAYER[seat], 0.2, 0.1));
    c.position.y = 0.06;
    c.scale.set(0.9, 1.05, 0.9);
    g.add(c);
  } else if (p === 8) {
    // Onça-pintada: atarracada, cabeça grande, rosetas com ponto dentro, ventre claro e cauda anelada.
    const fur = std('#dd9a3c', 0.85);
    const cream = std('#f7ead2', 0.9);
    const spot = std('#2a1a12', 0.9);
    const put = (m: THREE.Mesh, normal: THREE.Vector3) => m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    /** Rosetas sobre um elipsoide deitado em x. */
    const roses = (c: number[], r: number[], list: [number, number][], size: number, dot = true) => {
      for (const [u, a] of list) {
        const f = Math.sqrt(1 - u * u);
        const at = new THREE.Vector3(c[0] + u * r[0], c[1] + Math.cos(a) * f * r[1], c[2] + Math.sin(a) * f * r[2]);
        const n = new THREE.Vector3(u / r[0], (Math.cos(a) * f) / r[1], (Math.sin(a) * f) / r[2]).normalize();
        put(add(g, new THREE.TorusGeometry(size, size * 0.36, 5, 7), spot, at.x, at.y, at.z), n);
        if (dot) add(g, new THREE.SphereGeometry(size * 0.32, 6, 5), spot, at.x, at.y, at.z);
      }
    };
    const trunk = add(g, new THREE.SphereGeometry(1, 28, 20), fur, 0.05, 0.29);
    trunk.scale.set(0.215, 0.105, 0.098);
    add(g, new THREE.SphereGeometry(1, 20, 14), cream, 0.05, 0.27).scale.set(0.17, 0.095, 0.075);
    const rows: [number, number][] = [];
    for (const [k, u] of [-0.62, -0.3, 0.02, 0.34, 0.66].entries()) for (const a of k % 2 ? [0, 0.75, 1.45] : [0.38, 1.1]) rows.push([u, a], ...(a ? [[u, -a] as [number, number]] : []));
    roses([0.05, 0.29, 0], [0.217, 0.107, 0.1], rows, 0.0175);
    for (const [x, y] of [[-0.09, 0.27], [0.19, 0.28]]) for (const z of [-0.062, 0.062]) {
      // Coxa, pata e pintas cheias
      add(g, new THREE.SphereGeometry(0.06, 16, 12), fur, x, y - 0.01, z).scale.set(0.95, 1.2, 0.72);
      add(g, new THREE.CylinderGeometry(0.036, 0.029, 0.16, 12), fur, x - 0.005, 0.155, z);
      add(g, new THREE.SphereGeometry(0.037, 12, 8), fur, x - 0.02, 0.078, z).scale.set(1.3, 0.6, 1);
      const s = Math.sign(z);
      for (const [dx, h] of [[0.012, 0.235], [-0.02, 0.2], [0.012, 0.165], [-0.014, 0.13]]) add(g, new THREE.SphereGeometry(0.0095, 7, 5), spot, x + dx, h, z + s * (h > 0.21 ? 0.041 : 0.031)).scale.z = 0.4;
    }
    add(g, new THREE.CylinderGeometry(0.062, 0.085, 0.13, 16).rotateZ(1.05), fur, -0.145, 0.345);
    add(g, new THREE.SphereGeometry(0.084, 24, 18), fur, -0.21, 0.405).scale.set(1, 0.95, 1.02);
    roses([-0.21, 0.405, 0], [0.085, 0.081, 0.087], [[-0.45, 0.42], [-0.45, -0.42], [0.1, 0.25], [0.1, -0.25], [0.25, 1], [0.25, -1]], 0.0085, false);
    add(g, new RoundedBoxGeometry(0.07, 0.056, 0.078, 4, 0.024), cream, -0.282, 0.38);
    add(g, new RoundedBoxGeometry(0.05, 0.02, 0.034, 3, 0.009), fur, -0.29, 0.407);
    add(g, new THREE.SphereGeometry(0.0145, 10, 8), std('#c4596a', 0.5), -0.32, 0.4).scale.set(0.7, 0.75, 1.15);
    add(g, new THREE.BoxGeometry(0.006, 0.005, 0.045), spot, -0.317, 0.366);
    for (const s of [-1, 1]) {
      add(g, new THREE.SphereGeometry(0.03, 14, 10), fur, -0.185, 0.476, s * 0.056).scale.set(0.55, 1, 1);
      add(g, new THREE.SphereGeometry(0.02, 10, 8), spot, -0.196, 0.478, s * 0.056).scale.set(0.5, 1, 1);
      add(g, new THREE.SphereGeometry(0.0145, 10, 8), std('#e8c53a', 0.2), -0.272, 0.43, s * 0.036);
      add(g, new THREE.SphereGeometry(0.0085, 8, 6), spot, -0.28, 0.431, s * 0.039);
      for (const k of [0, 1]) add(g, new THREE.SphereGeometry(0.0045, 6, 5), spot, -0.305 + k * 0.014, 0.38 - k * 0.006, s * (0.037 + k * 0.003));
    }
    const curl = new THREE.CatmullRomCurve3([[0.25, 0.31], [0.32, 0.24], [0.35, 0.17], [0.4, 0.17], [0.42, 0.23]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
    add(g, new THREE.TubeGeometry(curl, 24, 0.021, 10), fur);
    for (const t of [0.3, 0.45, 0.6, 0.75, 0.88]) {
      const m = add(g, new THREE.TorusGeometry(0.018, 0.0075, 6, 14), spot);
      m.position.copy(curl.getPoint(t));
      put(m, curl.getTangent(t));
    }
    add(g, new THREE.SphereGeometry(0.0245, 12, 10), spot, 0.42, 0.235);
    // Lenço na cor do jogador
    const scarf = add(g, new THREE.TorusGeometry(0.076, 0.019, 8, 26), body, -0.15, 0.35);
    scarf.rotation.set(0, Math.PI / 2, 0.55, 'YXZ');
  } else if (p === 9) {
    // Mendigo: barba grisalha, gorro, cobertor nos ombros, caneca na mão e o vira-lata caramelo do lado.
    const skin = std('#b98058', 0.85);
    const coat = std('#6b6048', 0.95);
    const pants = std('#4b4f55', 0.95);
    const wool = std('#8b4b3a', 0.98);
    const stripe = std('#d8c39a', 0.98);
    const beard = std('#b9b4aa', 0.98);
    for (const z of [-0.05, 0.05]) {
      add(g, new THREE.CylinderGeometry(0.046, 0.05, 0.19, 14), pants, 0.02, 0.165, z);
      add(g, new RoundedBoxGeometry(0.115, 0.045, 0.066, 3, 0.02), std('#5a3d28', 0.9), 0, 0.083, z);
    }
    add(g, new THREE.BoxGeometry(0.008, 0.05, 0.042), stripe, -0.03, 0.18, 0.05).rotation.x = 0.15;
    add(g, new THREE.CylinderGeometry(0.085, 0.115, 0.26, 22), coat, 0.02, 0.36);
    for (const y of [0.32, 0.38, 0.44]) add(g, new THREE.SphereGeometry(0.009, 8, 6), dark, -0.09 + (y - 0.32) * 0.2, y);
    // Cobertor: aberto na frente, com listras e a barra na cor do jogador
    const wrap = (top: number, foot: number, h: number, y: number, m: THREE.Material) => {
      const c = add(g, new THREE.CylinderGeometry(top, foot, h, 28, 1, true, Math.PI * 1.5 + 0.62, Math.PI * 2 - 1.24), m, 0.02, y);
      (m as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      return c;
    };
    wrap(0.1, 0.158, 0.29, 0.385, wool);
    wrap(0.1335, 0.1395, 0.03, 0.36, stripe);
    wrap(0.1455, 0.1515, 0.03, 0.3, stripe);
    const trim = std(PLAYER[seat], 0.9);
    wrap(0.156, 0.163, 0.035, 0.255, trim);
    add(g, new THREE.SphereGeometry(0.102, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), wool, 0.03, 0.525).scale.y = 0.42;
    // Cabeça
    add(g, new THREE.SphereGeometry(0.078, 22, 16), skin, 0, 0.62);
    add(g, new THREE.SphereGeometry(0.068, 18, 14), beard, -0.032, 0.578).scale.set(0.85, 1.15, 1.02);
    add(g, new THREE.ConeGeometry(0.046, 0.1, 12).rotateX(Math.PI), beard, -0.06, 0.51).scale.z = 1.15;
    add(g, new THREE.CapsuleGeometry(0.009, 0.05, 4, 8).rotateX(Math.PI / 2), beard, -0.09, 0.603);
    add(g, new THREE.SphereGeometry(0.0185, 10, 8), skin, -0.087, 0.625);
    for (const z of [-0.029, 0.029]) {
      add(g, new THREE.SphereGeometry(0.0105, 8, 6), dark, -0.073, 0.645, z);
      add(g, new THREE.BoxGeometry(0.01, 0.009, 0.032), beard, -0.075, 0.662, z);
    }
    add(g, new THREE.SphereGeometry(0.084, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), trim, 0.006, 0.66).scale.y = 0.85;
    add(g, new THREE.TorusGeometry(0.077, 0.014, 8, 26).rotateX(Math.PI / 2), trim, 0.006, 0.668);
    add(g, new THREE.SphereGeometry(0.02, 10, 8), stripe, 0.01, 0.737);
    // Caneca de lata
    const arm = add(g, new THREE.CapsuleGeometry(0.026, 0.1, 4, 10).rotateZ(1.25), coat, -0.09, 0.4, 0.085);
    arm.rotation.y = 0.25;
    add(g, new THREE.SphereGeometry(0.027, 12, 10), skin, -0.155, 0.42, 0.1);
    add(g, new THREE.CylinderGeometry(0.03, 0.027, 0.058, 16), std('#c3cbce', 0.3, 0.6), -0.18, 0.445, 0.1);
    // Caramelo sentado
    const dog = new THREE.Group();
    const tan = std('#d08a3e', 0.9);
    const snout = std('#f0cf9c', 0.9);
    add(dog, new THREE.SphereGeometry(0.062, 18, 14), tan, 0.03, 0.055).scale.set(1.05, 0.95, 0.9);
    const chest = add(dog, new THREE.CapsuleGeometry(0.044, 0.075, 5, 14), tan, -0.008, 0.1);
    chest.rotation.z = -0.35;
    for (const z of [-0.026, 0.026]) {
      add(dog, new THREE.CylinderGeometry(0.014, 0.013, 0.09, 8), tan, -0.045, 0.045, z);
      add(dog, new THREE.SphereGeometry(0.017, 8, 6), snout, -0.053, 0.01, z).scale.set(1.3, 0.7, 1);
      const ear = add(dog, new THREE.ConeGeometry(0.019, 0.05, 8), std('#9a5f26', 0.9), -0.02, 0.225, z * 1.35);
      ear.rotation.set(z * 22, 0, -0.2);
      add(dog, new THREE.SphereGeometry(0.0075, 8, 6), dark, -0.072, 0.197, z * 0.75);
    }
    add(dog, new THREE.SphereGeometry(0.046, 16, 12), tan, -0.035, 0.185);
    add(dog, new THREE.CapsuleGeometry(0.02, 0.03, 4, 10).rotateZ(Math.PI / 2), snout, -0.083, 0.172);
    add(dog, new THREE.SphereGeometry(0.01, 8, 6), dark, -0.116, 0.178);
    add(dog, new THREE.TorusGeometry(0.043, 0.008, 6, 20).rotateX(Math.PI / 2), trim, -0.022, 0.142).rotation.z = -0.35;
    const wag = add(dog, new THREE.CapsuleGeometry(0.011, 0.07, 4, 8), tan, 0.1, 0.09);
    wag.rotation.z = -0.6;
    dog.position.set(-0.06, 0.06, -0.165);
    g.add(dog);
  } else if (p === 10) {
    // Flávio Hipotético: o do meme, que nem existe. Terno, faixa verde e amarela e um tiranossauro de montaria.
    const hide = std('#6fa52f', 0.75);
    const belly = std('#c9d873', 0.8);
    const crest = std('#1f7f86', 0.7);
    const claw = std('#fff3d0', 0.5);
    const gold = std('#f7c81e', 0.6);
    const suit = std('#22324a', 0.7);
    const skin = std('#e0aa84', 0.8);
    const hair = std('#33251c', 0.6);
    // Tiranossauro: corpo inclinado, rabo para trás e coxas fortes
    const trunk = add(g, new THREE.SphereGeometry(1, 26, 18), hide, 0.03, 0.29);
    trunk.scale.set(0.155, 0.1, 0.09);
    trunk.rotation.z = -0.35;
    const front = add(g, new THREE.SphereGeometry(1, 20, 14), belly, -0.02, 0.285);
    front.scale.set(0.12, 0.085, 0.07);
    front.rotation.z = -0.45;
    const tail = new THREE.CatmullRomCurve3([[0.12, 0.26], [0.22, 0.22], [0.31, 0.22], [0.39, 0.27]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
    for (let k = 0; k < 9; k++) {
      const at = tail.getPoint(k / 8);
      add(g, new THREE.SphereGeometry(0.066 * (1 - k / 9.5), 14, 10), hide, at.x, at.y).scale.x = 1.3;
      if (k > 0 && k < 8) add(g, new THREE.ConeGeometry(0.017, 0.042, 4), crest, at.x, at.y + 0.066 * (1 - k / 9.5) + 0.008);
    }
    for (const s of [-1, 1]) {
      add(g, new THREE.SphereGeometry(0.062, 16, 12), hide, 0.06, 0.24, s * 0.075).scale.set(1, 1.25, 0.7);
      const shin = add(g, new THREE.CylinderGeometry(0.031, 0.024, 0.12, 10), hide, 0.045, 0.135, s * 0.08);
      shin.rotation.z = -0.3;
      add(g, new RoundedBoxGeometry(0.105, 0.03, 0.062, 3, 0.013), hide, 0, 0.075, s * 0.08);
      for (const t of [-1, 0, 1]) add(g, new THREE.ConeGeometry(0.009, 0.026, 7).rotateZ(Math.PI / 2), claw, -0.06, 0.07, s * 0.08 + t * 0.02);
      const paw = add(g, new THREE.CapsuleGeometry(0.013, 0.045, 4, 8), hide, -0.135, 0.32, s * 0.066);
      paw.rotation.z = -0.95;
      for (const t of [-1, 1]) add(g, new THREE.ConeGeometry(0.006, 0.018, 6).rotateZ(Math.PI / 2), claw, -0.17, 0.307, s * 0.066 + t * 0.009);
    }
    add(g, new THREE.CapsuleGeometry(0.058, 0.09, 6, 16), hide, -0.115, 0.405).rotation.z = 0.5;
    // Cabeça com a boca aberta
    const head = new THREE.Group();
    head.position.set(-0.175, 0.505, 0);
    head.rotation.z = -0.12;
    g.add(head);
    add(head, new THREE.SphereGeometry(0.066, 18, 14), hide, 0.01, 0).scale.set(1.05, 1, 0.95);
    add(head, new RoundedBoxGeometry(0.15, 0.062, 0.094, 4, 0.024), hide, -0.075, 0.018);
    const jaw = add(head, new RoundedBoxGeometry(0.12, 0.028, 0.076, 3, 0.012), hide, -0.052, -0.05);
    jaw.rotation.z = 0.32;
    add(head, new THREE.BoxGeometry(0.09, 0.008, 0.05), std('#c2475a', 0.6), -0.05, -0.033).rotation.z = 0.32;
    for (const s of [-1, 1]) {
      for (let k = 0; k < 5; k++) add(head, new THREE.ConeGeometry(0.0085, 0.024, 6).rotateX(Math.PI), claw, -0.135 + k * 0.024, -0.02, s * 0.036);
      for (let k = 0; k < 3; k++) add(head, new THREE.ConeGeometry(0.007, 0.018, 6), claw, -0.1 + k * 0.024, -0.046 + k * 0.008, s * 0.03);
      add(head, new THREE.SphereGeometry(0.016, 10, 8), pale(), -0.02, 0.047, s * 0.043);
      add(head, new THREE.SphereGeometry(0.0095, 8, 6), dark, -0.03, 0.05, s * 0.05);
      add(head, new THREE.SphereGeometry(0.006, 6, 5), dark, -0.143, 0.042, s * 0.022);
    }
    for (const [x, y] of [[0.045, 0.06], [0.07, 0.025], [0.09, -0.02]]) add(head, new THREE.ConeGeometry(0.018, 0.045, 4), crest, x, y).rotation.z = -0.8;
    // Cavaleiro
    const man = new THREE.Group();
    man.position.set(0.035, 0.385, 0);
    man.scale.setScalar(0.92);
    g.add(man);
    for (const s of [-1, 1]) {
      const leg = add(man, new THREE.CapsuleGeometry(0.03, 0.1, 4, 10), suit, -0.03, -0.02, s * 0.088);
      leg.rotation.set(s * -0.22, 0, -0.35);
      add(man, new RoundedBoxGeometry(0.08, 0.034, 0.045, 3, 0.013), dark, -0.068, -0.1, s * 0.104);
      const arm = add(man, new THREE.CapsuleGeometry(0.023, 0.1, 4, 10), suit, -0.055, 0.115, s * 0.078);
      arm.rotation.z = -1.0;
      add(man, new THREE.SphereGeometry(0.023, 10, 8), skin, -0.115, 0.08, s * 0.07);
    }
    add(man, new THREE.CylinderGeometry(0.073, 0.066, 0.17, 20), suit, 0, 0.105).scale.z = 1.1;
    add(man, new THREE.SphereGeometry(0.073, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), suit, 0, 0.188).scale.set(1, 0.4, 1.1);
    add(man, new THREE.ConeGeometry(0.035, 0.1, 3).rotateX(Math.PI), pale(), -0.058, 0.155).scale.x = 0.6;
    add(man, new THREE.BoxGeometry(0.01, 0.1, 0.022), body, -0.08, 0.14);
    // Faixa em duas cores, do ombro à cintura
    for (const [m, r, dy] of [[gold, 0.081, 0], [std('#1f8f45', 0.6), 0.082, 0.021]] as const) {
      const sash = add(man, new THREE.CylinderGeometry(r, r, 0.021, 28, 1, true), m, 0, 0.1 + dy);
      m.side = THREE.DoubleSide;
      sash.rotation.x = 0.75;
      sash.scale.set(0.98, 1, 1.32);
    }
    add(man, new THREE.CylinderGeometry(0.026, 0.028, 0.04, 12), skin, 0, 0.225);
    add(man, new THREE.SphereGeometry(0.064, 22, 16), skin, -0.004, 0.285).scale.set(0.95, 1.1, 0.92);
    const top = add(man, new THREE.SphereGeometry(0.068, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.46), hair, 0.008, 0.298);
    top.rotation.z = -0.5;
    for (const s of [-1, 1]) {
      add(man, new THREE.BoxGeometry(0.022, 0.05, 0.008), hair, -0.004, 0.295, s * 0.059);
      add(man, new THREE.SphereGeometry(0.014, 8, 6), skin, 0.006, 0.28, s * 0.061);
    }
    add(man, new THREE.CapsuleGeometry(0.015, 0.05, 4, 10).rotateX(Math.PI / 2), hair, -0.034, 0.351, 0.006);
    add(man, new THREE.SphereGeometry(0.0135, 10, 8), skin, -0.067, 0.28);
    add(man, new THREE.BoxGeometry(0.01, 0.008, 0.03), pale(), -0.054, 0.249);
    for (const z of [-0.024, 0.024]) {
      add(man, new THREE.SphereGeometry(0.0085, 8, 6), dark, -0.06, 0.299, z);
      add(man, new THREE.BoxGeometry(0.008, 0.007, 0.026), hair, -0.062, 0.315, z);
    }
    // Rédea até a boca do bicho
    for (const s of [-1, 1]) {
      const [a, b] = [new THREE.Vector3(-0.07, 0.459, s * 0.064), new THREE.Vector3(-0.2, 0.475, s * 0.052)];
      const rein = add(g, new THREE.CylinderGeometry(0.005, 0.005, a.distanceTo(b), 6), body);
      rein.position.copy(a).add(b).multiplyScalar(0.5);
      rein.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    }
  } else if (p === 11) {
    const steel = std('#9dbbd2', 0.55, 0.1);
    const u = 0.00056;
    const art = new THREE.Group();
    const path = (l: number[][]) => l.map(([x, y]) => new THREE.Vector2((x - 715) * u, (1083 - y) * u));
    for (const { line, hole } of CHIFRUDO) {
      const shape = new THREE.Shape(path(line));
      if (hole) shape.holes.push(new THREE.Path(path(hole)));
      add(art, new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelSize: 0.001, bevelThickness: 0.008, bevelSegments: 1 }), steel, 0, 0, -0.01);
    }
    // O lado largo fica na frente do peão
    art.position.y = 0.112;
    art.rotation.y = -1.15;
    g.add(art);
    add(g, new RoundedBoxGeometry(0.49, 0.055, 0.1, 2, 0.012), std('#9b8a78', 0.95), 0, 0.085).rotation.y = -1.15;
  } else {
    const t = tvTower();
    t.position.y = 0.06;
    t.scale.set(1.25, 0.74, 1.25);
    g.add(t);
    add(g, new THREE.CylinderGeometry(0.17, 0.17, 0.012, 3), body, 0, 0.283);
  }
  g.scale.setScalar(0.86);
  return g;
}
