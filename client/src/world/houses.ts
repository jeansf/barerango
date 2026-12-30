import * as THREE from 'three';
import { FONT, INK, PLAYER } from '../theme.ts';
import { bush, Kit, mix, tree } from './kit.ts';

const WALL = '#f8f3e8';
const TRIM = '#ffffff';
const GLASS = '#5f9fba';
const LIT = '#ffe08a';
const WOOD = '#7d4a2a';
const GOLD = '#d9ad4a';
const STONE = '#cfc7b6';

/** Janela com caixilho, na frente (+z) ou numa lateral (lado = -1 ou 1 em x). */
function pane(k: Kit, w: number, h: number, x: number, y: number, z: number, side = 0, color = GLASS) {
  if (side) k.box(0.008, h + 0.016, w + 0.016, TRIM, x, y - 0.008, z).box(0.014, h, w, color, x, y, z);
  else k.box(w + 0.016, h + 0.016, 0.008, TRIM, x, y - 0.008, z).box(w, h, 0.014, color, x, y, z);
}

type Style = (k: Kit, roof: string, rich: number) => void;

/** Casinha térrea de telha, com porta, janela e, no bairro melhor, chaminé e varanda. */
const cottage: Style = (k, roof, rich) => {
  k.box(0.23, 0.012, 0.25, STONE, 0, 0, 0.01);
  k.box(0.2, 0.125, 0.19, WALL, 0, 0.012, 0);
  k.gable(0.25, 0.105, 0.26, roof, 0, 0.135, 0);
  k.box(0.25, 0.012, 0.262, mix(roof, INK, 0.3), 0, 0.127, 0);
  k.box(0.045, 0.085, 0.014, WOOD, -0.045, 0.012, 0.096);
  pane(k, 0.05, 0.045, 0.045, 0.055, 0.096, 0, LIT);
  for (const s of [-1, 1]) pane(k, 0.06, 0.045, s * 0.1, 0.055, 0, s);
  if (!rich) return;
  k.box(0.035, 0.09, 0.035, '#a8593c', 0.06, 0.17, -0.05).box(0.045, 0.012, 0.045, STONE, 0.06, 0.255, -0.05);
  k.box(0.2, 0.01, 0.06, mix(roof, TRIM, 0.35), 0, 0.12, 0.125);
  for (const x of [-0.09, 0.09]) k.rod(0.006, 0.006, 0.11, TRIM, x, 0.012, 0.145, 6);
};

/** Sobrado: dois andares, sacada e telhado de duas águas. */
const townhouse: Style = (k, roof, rich) => {
  k.box(0.25, 0.014, 0.28, STONE, 0, 0, 0.01);
  k.box(0.22, 0.12, 0.2, mix(roof, WALL, 0.78), 0, 0.014, 0);
  k.box(0.22, 0.115, 0.2, WALL, 0, 0.14, 0);
  k.box(0.235, 0.012, 0.215, TRIM, 0, 0.13, 0);
  k.gable(0.27, 0.11, 0.27, roof, 0, 0.255, 0);
  k.box(0.27, 0.012, 0.272, mix(roof, INK, 0.3), 0, 0.247, 0);
  // Sacada com guarda-corpo
  k.box(0.13, 0.012, 0.06, TRIM, 0.03, 0.135, 0.125).box(0.13, 0.03, 0.006, roof, 0.03, 0.147, 0.152);
  pane(k, 0.075, 0.075, 0.03, 0.15, 0.101, 0, LIT);
  k.box(0.045, 0.09, 0.014, WOOD, -0.06, 0.014, 0.101);
  pane(k, 0.07, 0.05, 0.045, 0.05, 0.101);
  for (const s of [-1, 1]) for (const y of [0.05, 0.175]) pane(k, 0.09, 0.045, s * 0.11, y, 0, s);
  k.box(0.035, 0.1, 0.035, '#a8593c', -0.06, 0.29, -0.05);
  if (rich) k.box(0.08, 0.05, 0.08, WALL, 0.04, 0.285, 0.09).gable(0.1, 0.04, 0.1, roof, 0.04, 0.335, 0.09, { ry: Math.PI / 2 });
};

/** Casa moderna: volumes brancos, laje na cor do dono, muito vidro e um espelho d'água. */
const modern: Style = (k, roof) => {
  k.box(0.28, 0.014, 0.32, STONE, 0, 0, 0.02);
  k.box(0.25, 0.13, 0.18, WALL, 0, 0.014, -0.02);
  k.box(0.27, 0.02, 0.24, roof, 0, 0.14, 0);
  k.box(0.17, 0.12, 0.19, WALL, -0.045, 0.16, -0.01);
  k.box(0.2, 0.022, 0.23, roof, -0.045, 0.28, 0);
  pane(k, 0.14, 0.095, 0.02, 0.025, 0.074, 0, LIT);
  pane(k, 0.125, 0.07, -0.045, 0.185, 0.088);
  for (const s of [-1, 1]) pane(k, 0.1, 0.07, s * 0.125, 0.045, -0.02, s);
  pane(k, 0.11, 0.06, 0.04, 0.19, -0.01, 1);
  k.box(0.03, 0.3, 0.05, '#a7683f', 0.1, 0.014, 0.05);
  k.box(0.13, 0.008, 0.06, '#4fb4d6', 0.03, 0.014, 0.14);
};

/** Bloco de superquadra: seis andares sobre pilotis. */
const block: Style = (k, roof) => {
  k.box(0.28, 0.012, 0.28, STONE, 0, 0, 0.01);
  for (const x of [-0.1, 0, 0.1]) for (const z of [-0.06, 0.06]) k.rod(0.009, 0.013, 0.055, TRIM, x, 0.012, z, 8);
  k.box(0.26, 0.31, 0.18, WALL, 0, 0.067, 0);
  for (let f = 0; f < 6; f++) {
    const y = 0.08 + f * 0.049;
    k.box(0.23, 0.028, 0.186, f % 3 === 1 ? LIT : GLASS, 0, y, 0);
    k.box(0.27, 0.007, 0.2, TRIM, 0, y + 0.034, 0);
  }
  for (const x of [-0.132, 0, 0.132]) k.box(0.016, 0.31, 0.196, roof, x, 0.067, 0);
  k.box(0.28, 0.024, 0.2, roof, 0, 0.375, 0);
  k.box(0.08, 0.035, 0.08, WALL, 0.03, 0.398, -0.02);
};

/** Mansão: telhado de quatro águas, colunata, duas alas; na última cor, também cúpula e piscina. */
const mansion: Style = (k, roof, rich) => {
  k.box(0.3, 0.016, 0.33, '#e8e0cf', 0, 0, 0.02);
  k.box(0.18, 0.21, 0.2, WALL, 0, 0.016, -0.02);
  for (const s of [-1, 1]) {
    k.box(0.075, 0.14, 0.17, WALL, s * 0.11, 0.016, -0.02);
    k.hip(0.1, 0.05, 0.2, roof, s * 0.11, 0.156, -0.02);
    pane(k, 0.035, 0.07, s * 0.115, 0.05, 0.066, 0, LIT);
    pane(k, 0.11, 0.07, s * 0.148, 0.05, -0.02, s);
  }
  k.box(0.215, 0.014, 0.235, rich ? GOLD : TRIM, 0, 0.224, -0.02);
  k.hip(0.23, 0.085, 0.25, roof, 0, 0.236, -0.02);
  // Pórtico
  for (const x of [-0.075, -0.027, 0.027, 0.075]) k.rod(0.009, 0.011, 0.17, TRIM, x, 0.016, 0.115, 10);
  k.box(0.19, 0.016, 0.06, TRIM, 0, 0.186, 0.108);
  k.gable(0.07, 0.05, 0.2, roof, 0, 0.2, 0.105, { ry: Math.PI / 2 });
  k.box(0.05, 0.11, 0.012, WOOD, 0, 0.016, 0.082);
  for (const x of [-0.058, 0.058]) pane(k, 0.032, 0.09, x, 0.04, 0.082, 0, LIT);
  for (const x of [-0.05, 0.05]) pane(k, 0.04, 0.03, x, 0.15, 0.082);
  if (!rich) return;
  k.rod(0.036, 0.042, 0.05, WALL, 0, 0.31, -0.02, 14);
  k.add(new THREE.SphereGeometry(0.044, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), GOLD, 0, 0.36, -0.02);
  k.rod(0.003, 0.005, 0.045, GOLD, 0, 0.4, -0.02, 6);
  k.box(0.13, 0.01, 0.05, TRIM, 0.08, 0.014, 0.16).box(0.115, 0.012, 0.036, '#4fb4d6', 0.08, 0.014, 0.16);
};

/** Por cor, do bairro mais barato ao mais caro: o modelo e se é a versão caprichada. */
const STYLES: [Style, number][] = [[cottage, 0], [cottage, 1], [townhouse, 0], [townhouse, 1], [modern, 0], [block, 0], [mansion, 0], [mansion, 1]];

let sign: THREE.CanvasTexture | null = null;
function hotelSign(color: string) {
  if (!sign) {
    const el = document.createElement('canvas');
    el.width = 256;
    el.height = 72;
    const c = el.getContext('2d')!;
    c.font = `800 60px ${FONT}`;
    c.textAlign = 'center';
    c.fillStyle = '#ffffff';
    c.fillText('HOTEL', 128, 58);
    sign = new THREE.CanvasTexture(el);
    sign.colorSpace = THREE.SRGBColorSpace;
    sign.anisotropy = 8;
  }
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.13, 0.02), new THREE.MeshStandardMaterial({ color: mix(color, INK, 0.25), roughness: 0.5 }));
  board.castShadow = true;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.1125), new THREE.MeshBasicMaterial({ map: sign, transparent: true, toneMapped: false }));
  face.position.z = 0.012;
  g.add(board, face);
  return g;
}

/** Hotel: da pousada de três andares às torres de vidro com piscina no terraço. */
function hotel(owner: number, group: number) {
  const g = new THREE.Group();
  const k = new Kit();
  const roof = PLAYER[owner];
  const floors = 3 + Math.round(group * 0.9);
  const fine = group >= 6;
  const F = 0.075;
  const tower = (x: number, w: number, n: number, glass: boolean) => {
    const h = n * F;
    k.box(w, h, 0.24, glass ? '#3f7f9c' : WALL, x, 0.08, 0);
    for (let f = 0; f < n; f++) {
      const y = 0.08 + f * F;
      if (glass) k.box(w + 0.012, 0.012, 0.252, fine ? GOLD : TRIM, x, y + F - 0.012, 0);
      else {
        k.box(w - 0.05, 0.036, 0.25, f % 2 ? LIT : GLASS, x, y + 0.024, 0).box(w + 0.01, 0.036, 0.19, GLASS, x, y + 0.024, 0);
        k.box(w + 0.02, 0.012, 0.275, TRIM, x, y + F - 0.01, 0);
      }
    }
    for (const s of [-1, 1]) k.box(0.022, h, 0.262, roof, x + s * (w / 2 - 0.02), 0.08, 0);
    k.box(w + 0.03, 0.03, 0.28, roof, x, 0.08 + h, 0);
    return 0.11 + h;
  };
  // Térreo com vitrine, marquise e entrada
  k.box(0.94, 0.014, 0.4, '#e8e0cf', 0, 0, 0.02);
  k.box(0.84, 0.075, 0.28, WALL, 0, 0.01, 0).box(0.78, 0.045, 0.29, LIT, 0, 0.018, 0);
  k.box(0.86, 0.016, 0.31, roof, 0, 0.076, 0);
  k.box(0.2, 0.014, 0.1, fine ? GOLD : roof, 0, 0.09, 0.185);
  for (const x of [-0.08, 0.08]) k.rod(0.006, 0.006, 0.09, TRIM, x, 0, 0.22, 8);
  let top: number;
  if (group < 2) {
    top = tower(0, 0.6, floors, false);
    k.gable(0.66, 0.12, 0.3, roof, 0, top - 0.005, 0);
    top += 0.1;
  } else if (group < 4) {
    top = tower(-0.14, 0.42, floors, false);
    k.box(0.08, 0.05, 0.08, WALL, -0.2, top, -0.04);
    const low = tower(0.26, 0.28, floors - 2, false);
    k.box(0.2, 0.012, 0.16, '#4fb4d6', 0.26, low, 0);
  } else {
    top = tower(-0.21, 0.32, floors, true);
    const low = tower(0.21, 0.32, floors - 2, true);
    // Passarela, piscina no terraço e heliponto
    k.box(0.14, 0.03, 0.12, TRIM, 0, 0.08 + (floors - 3) * F, 0);
    k.box(0.25, 0.014, 0.17, TRIM, 0.21, low, 0).box(0.22, 0.016, 0.13, '#4fb4d6', 0.21, low + 0.002, 0);
    k.rod(0.09, 0.09, 0.012, '#55646a', -0.21, top, 0, 24).box(0.012, 0.014, 0.07, TRIM, -0.24, top + 0.001, 0).box(0.012, 0.014, 0.07, TRIM, -0.18, top + 0.001, 0).box(0.06, 0.014, 0.012, TRIM, -0.21, top + 0.001, 0);
    if (fine) for (const [x, y] of [[-0.35, top], [-0.07, top], [0.07, low], [0.35, low]]) k.rod(0.004, 0.012, 0.1, GOLD, x, y, 0.1, 6).ball(0.014, GOLD, x, y + 0.105, 0.1);
  }
  for (const s of [-1, 1]) tree(k, s * 0.44, 0.13, fine ? 0.75 : 0.6, group >= 4 ? 'palmeira' : 'verde', group);
  g.add(k.build());
  const name = hotelSign(roof);
  name.position.set(group < 2 ? 0 : group < 4 ? -0.14 : -0.21, group < 2 ? top - 0.12 : top - 0.1, 0.16);
  name.scale.setScalar(group < 2 ? 0.95 : group < 4 ? 0.85 : 0.72);
  g.add(name);
  return g;
}

/** Nível 1 a 3: casas no padrão do bairro; 4: hotel. Origem no meio da faixa de cor. */
export function buildings(level: number, owner: number, group: number): THREE.Group {
  if (level >= 4) return hotel(owner, group);
  const g = new THREE.Group();
  const k = new Kit();
  const [style, rich] = STYLES[group];
  const gap = [0, 0, 0.42, 0.315][level];
  for (let n = 0; n < level; n++) {
    k.at((n - (level - 1) / 2) * gap, 0, [0, 1.28, 1.14, 1][level]);
    style(k, PLAYER[owner], rich);
  }
  k.at(0, 0);
  // Jardim: do arbusto ao ipê e à palmeira.
  const [a, b] = group >= 6 ? ['palmeira', 'palmeira'] as const : group >= 4 ? ['ipe', 'rosa'] as const : ['verde', 'verde'] as const;
  if (level === 1) {
    tree(k, -0.32, -0.02, 0.8, a, group);
    bush(k, 0.26, 0.09, 1.1, group);
  }
  if (level === 2) bush(k, 0, 0.12, 1, group);
  if (group >= 2 && level < 3) tree(k, 0.42, 0.02, 0.7, b, group + 1);
  g.add(k.build());
  return g;
}
