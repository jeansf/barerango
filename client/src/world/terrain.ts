import * as THREE from 'three';
import type { Tile } from '../../../shared/types.ts';
import { FONT, GROUP, INK, LUCK, money, PLAYER } from '../theme.ts';
import { type Ctx, icon, stroke, text, title } from './board.ts';
import { Kit, mix, tree } from './kit.ts';
import { at, center, CORNER, isCorner, spin, TOP } from './layout.ts';

/** Pixels por unidade na pintura de cada casa. */
const PX = 360;
const GOLD = '#d3ad55';
/** Terreno vago: areia e pedra, longe das cores dos jogadores. */
const SAND = '#efe7d6';
const PLOT = '#ddd1b8';
/** Chão das casas que não são terreno. */
const FLOOR: Record<string, string> = { luck: '#f3f1ec', tax: '#dfe6e8', mall: '#ece6e4' };
/** Onde fica a faixa da cor do bairro, entre o quintal e o nome. */
const STRIP = -0.32;

export interface Land {
  owner: number | null;
  level: number;
  rent: number;
  /** Terreno em festa. */
  party: boolean;
  /** Sem luz: não cobra aluguel. */
  dark: boolean;
}

/** Terrenos de uma cor e as casas especiais encostadas: é a vizinhança que faz a Sorte e o IPTU crescerem. */
interface Block {
  lots: number[];
  from: number;
  to: number;
}

/**
 * Aparência de uma casa. `tier` é o estágio (0 a 5): do conjunto, nos terrenos; da vizinhança, na Sorte e no IPTU;
 * nos shoppings, quantos o dono tem.
 * `prev` e `next` dizem se ela se junta à casa anterior e à seguinte.
 */
interface Look extends Land {
  tier: number;
  prev: boolean;
  next: boolean;
}

const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function findBlocks(tiles: Tile[]): Block[] {
  const lots = new Map<number, number[]>();
  tiles.forEach((t, i) => t.kind === 'lot' && lots.set(t.group, [...(lots.get(t.group) ?? []), i]));
  const special = (i: number) => ['luck', 'tax'].includes(tiles[i]?.kind);
  return [...lots.values()].map((list) => {
    let from = Math.min(...list);
    let to = Math.max(...list);
    // A Sorte e o IPTU encostados na ponta também entram no bairro.
    if (special(to + 1) && !list.includes(to + 2)) to++;
    if (special(from - 1)) from--;
    return { lots: list, from, to };
  });
}

/** Chão vivo das casas: cada uma é repintada, e ganha enfeites, conforme o dono constrói. */
export class Terrain {
  readonly group = new THREE.Group();
  private tiles: Tile[];
  private blocks: Block[];
  private spots: ({ canvas: HTMLCanvasElement; map: THREE.CanvasTexture; key: string; props: THREE.Group } | null)[];

  constructor(tiles: Tile[], anisotropy: number) {
    this.tiles = tiles;
    this.blocks = findBlocks(tiles);
    this.spots = tiles.map((_, i) => {
      if (isCorner(i)) return null;
      const canvas = document.createElement('canvas');
      canvas.width = PX;
      canvas.height = PX * CORNER;
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = anisotropy;
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1, CORNER).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map, color: '#ececec' }));
      face.receiveShadow = true;
      const props = new THREE.Group();
      const [x, z] = at(i);
      for (const o of [face, props]) {
        o.position.set(x, TOP, z);
        o.rotation.y = spin(i);
        this.group.add(o);
      }
      return { canvas, map, key: '', props };
    });
  }

  /** Terreno vizinho no mesmo lado do tabuleiro, pulando a Sorte ou o IPTU que houver no meio. */
  private beside(i: number, step: 1 | -1) {
    let j = i + step;
    if (['luck', 'tax'].includes(this.tiles[j]?.kind)) j += step;
    return this.tiles[j]?.kind === 'lot' && Math.floor(j / 8) === Math.floor(i / 8) ? j : null;
  }

  /** Lotes lado a lado, do mesmo dono e no mesmo nível, viram um conjunto só. */
  private joined(i: number, step: 1 | -1, land: Land[]): boolean {
    if (this.tiles[i].kind === 'lot') {
      const j = this.beside(i, step);
      return j !== null && land[i].owner !== null && land[j].owner === land[i].owner && land[j].level === land[i].level;
    }
    // A casa especial no meio do conjunto também se abre para os dois lados.
    const [a, b] = [i - 1, i + 1];
    if (!['luck', 'tax'].includes(this.tiles[i].kind) || this.tiles[a]?.kind !== 'lot') return false;
    return this.beside(a, 1) === b && this.joined(a, 1, land);
  }

  /** Sorte ou Azar e IPTU não têm dono: crescem com o que se compra e constrói em volta, de quem quer que seja. */
  private around(b: Block, land: Land[]) {
    const work = b.lots.reduce((n, i) => n + (land[i].owner === null ? 0 : 1 + land[i].level), 0);
    return work ? Math.min(5, 1 + Math.floor(work / b.lots.length)) : 0;
  }

  update(land: Land[]) {
    this.spots.forEach((spot, i) => {
      if (!spot) return;
      const b = this.blocks.find((x) => i >= x.from && i <= x.to);
      const [prev, next] = [this.joined(i, -1, land), this.joined(i, 1, land)];
      const set = prev || next;
      const tier = this.tiles[i].kind === 'lot' ? (set ? 1 + land[i].level : 0)
        : this.tiles[i].kind === 'mall' ? (land[i].owner === null ? 0 : land.filter((l, j) => this.tiles[j].kind === 'mall' && l.owner === land[i].owner).length)
        : !b ? 0 : Math.max(this.around(b, land), set ? 1 + land[i - 1].level : 0);
      const look: Look = { ...land[i], tier, prev, next };
      const key = JSON.stringify(look);
      if (key === spot.key) return;
      spot.key = key;
      const c = spot.canvas.getContext('2d')!;
      c.setTransform(PX, 0, 0, PX, PX / 2, (PX * CORNER) / 2);
      this.paint(c, i, look);
      spot.map.needsUpdate = true;
      this.decorate(spot.props, i, look);
    });
  }

  /** Para onde fica a casa seguinte, no eixo x da casa. */
  private step(i: number) {
    const [x0, z0] = center(i);
    const [x1, z1] = center(i % 8 === 7 ? i - 1 : i + 1);
    const a = spin(i);
    const d = Math.sign((x1 - x0) * Math.cos(a) - (z1 - z0) * Math.sin(a));
    return i % 8 === 7 ? -d : d;
  }

  // ---- pintura ----

  private paint(c: Ctx, i: number, k: Look) {
    const t = this.tiles[i];
    const lot = t.kind === 'lot';
    const mine = k.owner === null ? null : PLAYER[k.owner];
    // Vago é neutro; comprado, o chão puxa de leve para a cor do dono.
    const base = mine ? mix(lot ? '#f4eddd' : '#f3eee8', mine, 0.3) : lot ? SAND : FLOOR[t.kind];
    const dir = this.step(i);
    const top = -CORNER / 2;
    const wash = c.createLinearGradient(0, top, 0, -top);
    wash.addColorStop(0, mix(base, '#ffffff', 0.12));
    wash.addColorStop(1, mix(base, INK, 0.04));
    c.fillStyle = wash;
    c.fillRect(-0.5, top, 1, CORNER);
    if (t.kind === 'luck') this.lucky(c);

    // Grão fino de papel, para a cor não ficar chapada.
    const rnd = random(i * 977 + 13);
    for (let q = 0; q < 260; q++) {
      c.fillStyle = q % 2 ? 'rgba(255,255,255,.06)' : 'rgba(20,36,43,.035)';
      c.fillRect(rnd() - 0.5, (rnd() - 0.5) * CORNER, 0.02 + rnd() * 0.05, 0.006);
    }
    if (lot) this.yard(c, i, k, mine ? mix('#e6dcc4', mine, 0.5) : PLOT, dir);
    if (t.kind === 'mall') this.pavement(c, base);
    if (k.party) this.confetti(c, i);

    if (mine) this.border(c, k, dir);
    else {
      stroke(c, mix(base, INK, 0.38), 0.016);
      c.strokeRect(-0.5, top, 1, CORNER);
    }

    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    if (t.kind === 'mall' && !mine) {
      c.save();
      c.translate(0, top + 0.46);
      icon(c, t);
      c.restore();
    }
    if (t.kind === 'luck') {
      c.fillStyle = LUCK.goodDeep;
      text(c, 'Sorte', 0.07, 0.27, 0.8, '800 condensed');
      c.fillStyle = LUCK.badDeep;
      text(c, 'ou Azar', 0.31, 0.24, 0.8, '800 condensed');
      c.save();
      c.translate(0, 0.55);
      c.scale(0.62, 0.62);
      icon(c, t);
      c.restore();
    } else {
      const two = t.name.length > 9 && t.name.includes(' ');
      title(c, t.name, lot ? (two ? 0.04 : 0.13) : two ? 0.08 : 0.17, 0.215, INK);
    }

    if (k.dark) {
      c.fillStyle = 'rgba(16, 24, 38, .62)';
      c.fillRect(-0.5, top, 1, CORNER);
    }
    const owned = !!mine && (k.rent > 0 || k.dark);
    if (owned || t.kind === 'tax') {
      // Placa do aluguel na cor do dono.
      const [x, w] = [0, 0.64];
      c.fillStyle = k.dark ? '#1b2430' : owned ? mix(mine, INK, 0.18) : INK;
      c.beginPath();
      c.roundRect(x - w / 2, 0.47, w, 0.2, 0.04);
      c.fill();
      c.fillStyle = '#ffffff';
      text(c, k.dark ? 'Sem luz' : owned ? money(k.rent) : '10%', 0.63, 0.165, w - 0.08, '700 condensed', x);
    } else if (t.price) {
      // Etiqueta de venda
      c.fillStyle = '#fffaf0';
      c.beginPath();
      c.roundRect(-0.29, 0.47, 0.58, 0.2, 0.04);
      c.fill();
      stroke(c, mix(base, INK, 0.3), 0.01);
      c.stroke();
      c.fillStyle = INK;
      text(c, money(t.price), 0.625, 0.15, 0.5, '700 condensed');
    }
  }

  /** Sorte ou Azar: metade turquesa, metade magenta, como o verso das cartas, com um cartão limpo para o nome. */
  private lucky(c: Ctx) {
    c.fillStyle = LUCK.goodLight;
    c.fillRect(-0.5, -0.8, 1, 1.6);
    c.fillStyle = LUCK.badLight;
    c.beginPath();
    for (const [x, y] of [[0.5, -0.45], [0.5, 0.8], [-0.5, 0.8], [-0.5, 0.45]]) c.lineTo(x, y);
    c.fill();
    c.fillStyle = '#fdf7e8';
    c.beginPath();
    c.roundRect(-0.41, -0.2, 0.82, 0.92, 0.06);
    c.fill();
    stroke(c, '#c99a45', 0.014);
    c.stroke();
    c.beginPath();
    c.roundRect(-0.41, -0.73, 0.82, 0.47, 0.06);
    c.fillStyle = '#f6edd6';
    c.fill();
    c.stroke();
  }

  /** Chão de festa: moldura dourada e confete. */
  private confetti(c: Ctx, i: number) {
    const rnd = random(i * 131 + 7);
    const colors = ['#ffd23f', '#ff6b57', '#5cc8f2', '#7ee08a', '#ffffff', '#ff9bd0'];
    c.save();
    c.beginPath();
    c.rect(-0.5, -0.8, 1, 1.6);
    c.clip();
    for (let q = 0; q < 95; q++) {
      c.save();
      c.translate(rnd() - 0.5, (rnd() - 0.5) * 1.6);
      c.rotate(rnd() * 3);
      c.globalAlpha = 0.85;
      c.fillStyle = colors[q % colors.length];
      if (q % 3) c.fillRect(-0.016, -0.007, 0.032, 0.014);
      else {
        c.beginPath();
        c.arc(0, 0, 0.011, 0, 7);
        c.fill();
      }
      c.restore();
    }
    c.restore();
    stroke(c, '#f2bd2c', 0.022);
    c.strokeRect(-0.405, -0.705, 0.81, 1.41);
  }

  /** Quintal onde se constrói, e a faixa da cor do bairro na frente dele. No conjunto, um só piso atravessa as casas. */
  private yard(c: Ctx, i: number, k: Look, floor: string, dir: number) {
    const shift = (((((i % 8) * dir) % 1) + 1) % 1);
    c.save();
    c.beginPath();
    c.rect(-0.5, -0.8, 1, 0.8 + STRIP);
    c.clip();
    c.fillStyle = floor;
    c.fillRect(-0.5, -0.8, 1, 0.5);
    if (k.owner === null) {
      // Lote vago: só a demarcação.
      stroke(c, mix(floor, INK, 0.28), 0.012);
      c.setLineDash([0.05, 0.04]);
      c.strokeRect(-0.36, -0.7, 0.72, 0.3);
      c.setLineDash([]);
    } else if (k.level === 0) {
      c.fillStyle = 'rgba(255,255,255,.13)';
      for (let x = -1.5; x < 1; x += 0.25) {
        c.beginPath();
        for (const [a, b] of [[0, STRIP], [0.125, STRIP], [0.605, -0.8], [0.48, -0.8]]) c.lineTo(x - (shift % 0.25) + a, b);
        c.fill();
      }
    } else if (k.level < 4) {
      // Jardim, com o caminho de pedra até a porta de cada casa
      c.fillStyle = mix(floor, '#7da653', 0.42);
      c.fillRect(-0.5, -0.8, 1, 0.5);
      c.fillStyle = 'rgba(255,255,255,.09)';
      for (let x = 0; x < 1; x += 0.25) c.fillRect(-0.5 + x, -0.8, 0.125, 0.5);
      const gap = [0, 0, 0.42, 0.315][k.level];
      c.fillStyle = '#e9e1cf';
      for (let n = 0; n < k.level; n++) {
        const x = (n - (k.level - 1) / 2) * gap;
        c.fillRect(x - 0.04, -0.5, 0.08, 0.5 + STRIP);
      }
    } else {
      // Calçadão de pedra portuguesa em ondas.
      c.fillStyle = mix('#efe8d8', floor, 0.3);
      c.fillRect(-0.5, -0.8, 1, 0.5);
      stroke(c, mix(floor, INK, 0.25), 0.026);
      for (let y = -0.85; y < STRIP + 0.05; y += 0.1) {
        c.beginPath();
        for (let x = -0.55; x <= 0.56; x += 0.05) c.lineTo(x, y + Math.sin((x + shift) * Math.PI * 4) * 0.026);
        c.stroke();
      }
    }
    c.restore();
    const group = GROUP[this.tiles[i].group];
    c.fillStyle = k.owner === null ? mix(group, SAND, 0.25) : group;
    c.fillRect(-0.5, STRIP, 1, 0.085);
    c.fillStyle = 'rgba(255,255,255,.75)';
    c.fillRect(-0.5, STRIP - 0.012, 1, 0.012);
    c.fillRect(-0.5, STRIP + 0.085, 1, 0.012);
  }

  private pavement(c: Ctx, base: string) {
    stroke(c, mix(base, INK, 0.12), 0.012);
    for (let q = -5; q <= 5; q++) {
      c.beginPath();
      c.moveTo(q * 0.2 - 0.8, -0.8);
      c.lineTo(q * 0.2 + 0.8, 0.8);
      c.moveTo(q * 0.2 + 0.8, -0.8);
      c.lineTo(q * 0.2 - 0.8, 0.8);
      c.stroke();
    }
  }

  /** Contorno na cor do dono. No conjunto, só a volta de fora, com filete dourado. */
  private border(c: Ctx, k: Look, dir: number) {
    const color = PLAYER[k.owner!];
    const w = k.tier ? 0.06 : 0.05;
    const left = !(dir > 0 ? k.prev : k.next);
    const right = !(dir > 0 ? k.next : k.prev);
    const sides = (color: string, w: number, gap: number) => {
      c.fillStyle = color;
      c.fillRect(-0.5, -0.8 + gap, 1, w);
      c.fillRect(-0.5, 0.8 - w - gap, 1, w);
      if (left) c.fillRect(-0.5 + gap, -0.8 + gap, w, 1.6 - gap * 2);
      if (right) c.fillRect(0.5 - w - gap, -0.8 + gap, w, 1.6 - gap * 2);
    };
    if (k.tier) sides(k.tier >= 3 ? GOLD : '#ece6d8', w + 0.018, 0);
    sides(color, w, 0);
    c.fillStyle = INK;
    for (const [on, x] of [[left, -0.5], [right, 0.488]] as const) if (on) c.fillRect(x, -0.8, 0.012, 1.6);
  }

  // ---- enfeites em 3D ----

  private decorate(g: THREE.Group, i: number, k: Look) {
    g.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    g.clear();
    const t = this.tiles[i];
    if (t.kind === 'luck') return luckyHouse(g, k.tier);
    if (t.kind === 'tax') return taxOffice(g, k.tier);
    if (k.owner === null) return;
    if (t.kind === 'mall') return mallBuilding(g, PLAYER[k.owner], k.tier);
    const dir = this.step(i);
    const kind = t.group >= 6 ? 'palmeira' : t.group >= 4 ? 'ipe' : 'verde';
    const kit = new Kit();
    const [a, b] = [k.prev ? 0 : -dir, k.next ? 0 : dir];
    // Árvores só nas pontas livres
    if (k.level >= 2) for (const s of [a, b]) if (s) tree(kit, s * 0.44, -0.33, 0.45, kind, i);
    if (k.tier) {
      this.fence(kit, PLAYER[k.owner], a, b);
      if (k.next) seam(kit, dir * 0.5, k.level, kind, i);
      // Do outro lado da casa especial, o conjunto continua.
      if (k.prev && this.tiles[i - 1].kind !== 'lot') seam(kit, -dir * 0.5, k.level, kind, i + 1);
    }
    if (kit.empty) return;
    g.add(kit.build());
  }

  /** Mureta baixa em volta do conjunto; `a` e `b` são as pontas fechadas (-1, 1 ou 0). */
  private fence(kit: Kit, color: string, a: number, b: number) {
    kit.box(1, 0.045, 0.022, CREAM, 0, 0, -0.783).box(1, 0.012, 0.03, color, 0, 0.045, -0.783);
    for (const s of [a, b]) if (s) kit.box(0.022, 0.045, 0.44, CREAM, s * 0.485, 0, -0.565).box(0.03, 0.012, 0.44, color, s * 0.485, 0.045, -0.565).box(0.04, 0.085, 0.04, color, s * 0.48, 0, -0.345).ball(0.02, GOLDEN, s * 0.48, 0.1, -0.345);
  }

  /** O que está de pé numa casa. */
  props(i: number) {
    return this.spots[i]!.props;
  }

  /** Enfeites que se mexem. `t` em segundos. */
  tick(t: number) {
    for (const spot of this.spots) for (const o of spot?.props.children ?? []) (o.userData.tick as ((t: number) => void) | undefined)?.(t);
  }
}

/** O que nasce na divisa de dois lotes do mesmo conjunto: horta, parquinho, fonte, praça e, entre hotéis, a passarela. */
function seam(k: Kit, x: number, level: number, kind: 'verde' | 'ipe' | 'palmeira', seed: number) {
  const z = -0.56;
  if (level === 0) {
    k.box(0.2, 0.02, 0.2, '#8a6a44', x, 0, z);
    for (let n = 0; n < 9; n++) k.ball(0.022, ['#6f9a48', '#e5674f', '#ffcf5a'][n % 3], x - 0.06 + (n % 3) * 0.06, 0.028, z - 0.06 + Math.floor(n / 3) * 0.06);
    return;
  }
  if (level === 1) {
    // Parquinho: areia, escorregador e balanço
    k.rod(0.13, 0.13, 0.008, '#ecd9a6', x, 0, z, 24);
    k.box(0.04, 0.08, 0.04, '#2f86d8', x - 0.055, 0.008, z).box(0.1, 0.008, 0.036, '#ffcf33', x + 0.012, 0.045, z, { rz: -0.72 });
    for (const s of [-1, 1]) k.rod(0.004, 0.004, 0.1, '#e5402f', x + 0.03 + s * 0.035, 0.008, z + 0.075, 6);
    k.box(0.08, 0.006, 0.006, '#e5402f', x + 0.03, 0.106, z + 0.075).box(0.022, 0.005, 0.016, '#ffffff', x + 0.03, 0.04, z + 0.075).box(0.002, 0.062, 0.002, '#8f9ca1', x + 0.021, 0.044, z + 0.075).box(0.002, 0.062, 0.002, '#8f9ca1', x + 0.039, 0.044, z + 0.075);
    return;
  }
  if (level === 2) {
    // Fonte
    k.rod(0.095, 0.1, 0.03, '#efe8d8', x, 0, z + 0.05, 24).rod(0.08, 0.08, 0.006, '#4fb4d6', x, 0.027, z + 0.05, 24);
    k.rod(0.012, 0.018, 0.06, '#efe8d8', x, 0.03, z + 0.05, 10).rod(0.045, 0.02, 0.016, '#efe8d8', x, 0.085, z + 0.05, 18).rod(0.036, 0.036, 0.004, '#7fd0ea', x, 0.099, z + 0.05, 18).ball(0.014, '#bfe9f7', x, 0.112, z + 0.05);
    return;
  }
  if (level === 3) {
    k.box(0.1, 0.012, 0.36, '#e9e1cf', x, 0, z);
    tree(k, x, z - 0.1, 0.62, kind, seed);
    k.rod(0.004, 0.007, 0.16, '#4d5358', x, 0.012, z + 0.13, 6).ball(0.018, '#ffe9a0', x, 0.18, z + 0.13);
    k.box(0.07, 0.02, 0.026, '#a7683f', x, 0.012, z + 0.05);
    return;
  }
  k.box(0.2, 0.05, 0.1, '#6fa9c0', x, 0.19, z - 0.06).box(0.21, 0.01, 0.115, '#ffffff', x, 0.24, z - 0.06).box(0.21, 0.01, 0.115, '#ffffff', x, 0.182, z - 0.06);
  k.rod(0.01, 0.012, 0.182, '#ffffff', x, 0, z - 0.06, 8);
  tree(k, x, z + 0.12, 0.6, kind, seed);
}

/** Parte móvel de uma casa: `tick` recebe o objeto e o tempo. */
function moving<T extends THREE.Object3D>(g: THREE.Group, o: T, tick: (o: T, t: number) => void) {
  o.userData.tick = (t: number) => tick(o, t);
  tick(o, 0);
  g.add(o);
  return o;
}

const GOLDEN = '#e0a92e';
const CREAM = '#faf5e8';

const plates = new Map<string, THREE.CanvasTexture>();
/** Letreiro de uma palavra. */
function plate(word: string, floor: string, ink: string, w: number, h: number) {
  const key = `${word}${floor}`;
  if (!plates.has(key)) {
    const el = document.createElement('canvas');
    el.width = 512;
    el.height = Math.round((512 * h) / w);
    const c = el.getContext('2d')!;
    c.fillStyle = floor;
    c.fillRect(0, 0, el.width, el.height);
    c.fillStyle = ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `800 ${el.height * 0.72}px ${FONT}`;
    c.fillText(word, 256, el.height * 0.54, 480);
    const map = new THREE.CanvasTexture(el);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    plates.set(key, map);
  }
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: plates.get(key)! }));
}

/** Roda da sorte: gomos turquesa e magenta, com pinos. */
function wheel(r: number) {
  const k = new Kit();
  for (let n = 0; n < 12; n++) {
    k.add(new THREE.CylinderGeometry(r, r, 0.024, 6, 1, false, (n * Math.PI) / 6, Math.PI / 6), n % 2 ? LUCK.bad : n % 4 ? LUCK.goodLight : LUCK.good, 0, 0, 0, { rx: Math.PI / 2 });
    const a = (n * Math.PI) / 6;
    k.ball(0.011, '#ffffff', Math.sin(a) * r * 0.93, -Math.cos(a) * r * 0.93, 0.014);
  }
  k.add(new THREE.TorusGeometry(r, 0.013, 8, 36), '#fffaf0').ball(r * 0.2, '#fffaf0', 0, 0, 0.01);
  return k.build();
}

/**
 * Sorte ou Azar: sempre em turquesa e magenta, nunca na cor de quem comprou em volta.
 * Cresce com o bairro: carta, banca, quiosque, lotérica, roda da sorte e palácio.
 */
function luckyHouse(g: THREE.Group, stage: number) {
  const k = new Kit();
  const z = -0.6;
  if (stage < 2) {
    if (stage) {
      k.box(0.3, 0.13, 0.13, CREAM, 0, 0, z - 0.04).box(0.32, 0.012, 0.16, LUCK.bad, 0, 0.09, z - 0.03);
      for (let n = 0; n < 5; n++) k.box(0.066, 0.012, 0.2, n % 2 ? CREAM : LUCK.good, -0.132 + n * 0.066, 0.16, z - 0.01, { rx: 0.3 });
      tree(k, 0.33, z, 0.7, 'verde');
      g.add(k.build());
    }
    const card = new Kit().box(0.17, 0.24, 0.007, LUCK.good, 0, -0.12, 0.004).box(0.17, 0.24, 0.007, LUCK.bad, 0, -0.12, -0.004)
      .add(new THREE.CylinderGeometry(0.05, 0.05, 0.004, 5), '#dcf6f4', 0, 0, 0.009, { rx: Math.PI / 2 }).add(new THREE.CylinderGeometry(0.05, 0.05, 0.004, 5), '#fcdbe8', 0, 0, -0.009, { rx: Math.PI / 2 }).build();
    moving(g, card, (o, t) => {
      o.position.set(stage ? -0.33 : 0, 0.22 + Math.sin(t * 1.7) * 0.03, z);
      o.rotation.y = t * 1.3;
    });
    return;
  }
  const w = stage >= 5 ? 0.62 : stage >= 3 ? 0.56 : 0.34;
  const h = stage >= 5 ? 0.36 : stage >= 3 ? 0.2 : 0.17;
  k.box(w + 0.08, 0.014, 0.34, '#d8cba6', 0, 0, z + 0.02);
  k.box(w, h, 0.2, CREAM, 0, 0.014, z - 0.04);
  // Vitrine, balcão e toldo listrado
  k.box(w * 0.86, 0.075, 0.012, '#ffe08a', 0, 0.045, z + 0.062).box(w * 0.9, 0.02, 0.05, LUCK.bad, 0, 0.025, z + 0.08);
  const n = stage >= 3 ? 9 : 5;
  for (let q = 0; q < n; q++) k.box(w / n, 0.01, 0.1, q % 2 ? CREAM : LUCK.good, -w / 2 + (w / n) * (q + 0.5), 0.135, z + 0.1, { rx: 0.42 });
  if (stage === 2) k.hip(w + 0.08, 0.1, 0.28, LUCK.good, 0, h + 0.014, z - 0.04).ball(0.025, LUCK.bad, 0, h + 0.125, z - 0.04);
  else k.box(w + 0.05, 0.026, 0.25, LUCK.bad, 0, h + 0.014, z - 0.04).box(w + 0.02, 0.012, 0.22, LUCK.good, 0, h + 0.04, z - 0.04);
  if (stage >= 5) {
    // Segundo andar, colunas e cúpula
    for (let q = 0; q < 6; q++) k.box(0.055, 0.08, 0.012, '#6fa9c0', -0.24 + q * 0.096, 0.23, z + 0.062);
    for (const x of [-0.3, -0.1, 0.1, 0.3]) k.rod(0.012, 0.014, 0.3, '#ffffff', x, 0.014, z + 0.09);
    k.add(new THREE.SphereGeometry(0.11, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), LUCK.good, 0.17, h + 0.04, z - 0.04).rod(0.004, 0.006, 0.07, LUCK.bad, 0.17, h + 0.145, z - 0.04, 6);
  }
  for (const s of stage >= 4 ? [-1, 1] : [1]) tree(k, s * 0.43, z + 0.12, 0.7, 'verde');
  g.add(k.build());
  if (stage >= 3) {
    const sign = plate(stage >= 5 ? 'PALÁCIO DA SORTE' : 'LOTÉRICA', LUCK.badDeep, '#ffffff', stage >= 5 ? 0.44 : 0.34, 0.06);
    sign.position.set(stage >= 4 ? -0.08 : 0, stage >= 5 ? 0.35 : 0.188, z + 0.0645);
    if (stage >= 5) sign.position.z = z + 0.106;
    g.add(sign);
  }
  if (stage >= 4) {
    const spin = moving(g, wheel(stage >= 5 ? 0.13 : 0.115), (o, t) => {
      // Gira forte e vai parando, de novo e de novo.
      const c = t % 6;
      o.rotation.z = -(Math.floor(t / 6) * 2.3 + 14 * (1 - (1 - Math.min(1, c / 4.5)) ** 3));
    });
    spin.position.set(stage >= 5 ? -0.17 : 0.16, h + (stage >= 5 ? 0.19 : 0.175), z - 0.02);
  } else {
    moving(g, new Kit().rod(0.05, 0.05, 0.014, LUCK.good, 0, -0.007, 0, 24).rod(0.036, 0.036, 0.018, LUCK.goodLight, 0, -0.009, 0, 5).build(true), (o, t) => {
      o.position.set(stage === 2 ? 0 : 0.17, h + 0.2 + Math.sin(t * 2) * 0.025, z);
      o.rotation.set(Math.PI / 2, 0, t * 1.6);
    });
  }
}

/** IPTU: a repartição ganha andares com o bairro, sempre em pedra e azul-acinzentado. */
function taxOffice(g: THREE.Group, stage: number) {
  const k = new Kit();
  const z = -0.58;
  const floors = Math.max(1, stage);
  const w = stage ? 0.56 : 0.3;
  const stone = '#e9e6dc';
  const slate = '#4d6470';
  k.box(w + 0.12, 0.018, 0.32, '#c9cdca', 0, 0, z).box(w + 0.07, 0.018, 0.28, '#d8dbd7', 0, 0.018, z);
  k.box(w, 0.13 * floors, 0.18, stone, 0, 0.036, z - 0.03);
  for (let f = 0; f < floors; f++) {
    const n = stage ? 5 : 2;
    for (let q = 0; q < n; q++) k.box(w / n - 0.045, 0.07, 0.012, f % 2 ? '#ffe08a' : '#7aa7ba', -w / 2 + (w / n) * (q + 0.5), 0.066 + f * 0.13, z + 0.06);
    k.box(w + 0.02, 0.012, 0.2, slate, 0, 0.154 + f * 0.13, z - 0.03);
  }
  const top = 0.036 + 0.13 * floors;
  if (stage) for (let q = 0; q < 6; q++) k.rod(0.011, 0.013, top - 0.036, '#ffffff', -w / 2 + 0.03 + q * ((w - 0.06) / 5), 0.036, z + 0.09);
  k.gable(0.24, 0.1, w + 0.05, slate, 0, top, z - 0.01, { ry: Math.PI / 2 });
  if (stage) for (const s of [-1, 1]) tree(k, s * 0.42, z + 0.06, 0.6, 'verde', 1);
  g.add(k.build());
  if (stage >= 2) {
    const sign = plate('PREFEITURA', '#4d6470', '#ffffff', 0.32, 0.05);
    sign.position.set(0, top - 0.002, z + 0.112);
    g.add(sign);
  }
  // Moeda com o porcento: some no telhado, como o imposto.
  const coin = plate('%', '#e0a92e', '#4a3208', 0.09, 0.09);
  const coins = new THREE.Group();
  const back = coin.clone();
  back.rotation.y = Math.PI;
  coin.position.z = 0.0095;
  back.position.z = -0.0095;
  coins.add(coin, back, new Kit().rod(0.075, 0.075, 0.018, GOLDEN, 0, -0.009, 0, 28, { rx: Math.PI / 2 }).build(true));
  moving(g, coins, (o, t) => {
    const c = (t % 3) / 3;
    o.position.set(0, top + 0.42 - Math.max(0, c - 0.6) * 0.95, z);
    o.scale.setScalar(c < 0.1 ? Math.max(0.01, c * 10) : c > 0.85 ? Math.max(0.01, (1 - c) / 0.15) : 1);
    o.rotation.y = t * 2.4;
  });
}

/** Shopping na cor do dono. Cresce com quantos ele tem: com um, uma galeria; com dois, átrio de vidro; com três, dois andares e cúpula. */
function mallBuilding(g: THREE.Group, color: string, count: number) {
  const k = new Kit();
  const z = -0.57;
  const size = Math.min(3, Math.max(1, count));
  const w = [0.46, 0.68, 0.86][size - 1];
  const h = [0.15, 0.22, 0.27][size - 1];
  let top = h + 0.05;
  k.box(Math.min(0.96, w + 0.1), 0.014, 0.4, '#d6cfdd', 0, 0, z + 0.03);
  k.box(w, h, 0.26, '#f6f1e8', 0, 0.014, z).box(w + 0.03, 0.035, 0.29, color, 0, h + 0.014, z);
  k.box(w * 0.88, 0.06, 0.012, '#ffe08a', 0, 0.035, z + 0.13);
  const doors = size * 2 + 2;
  for (let q = 0; q < doors; q++) k.box(0.008, 0.07, 0.018, '#ffffff', w * 0.84 * (q / (doors - 1) - 0.5), 0.03, z + 0.13);
  k.box(w * 0.92, 0.012, 0.05, color, 0, 0.108, z + 0.15);
  if (size === 3) {
    // Segundo andar recuado, com letreiro aceso
    k.box(w * 0.74, 0.15, 0.2, '#fbf7ee', 0, h + 0.049, z - 0.02).box(w * 0.78, 0.028, 0.23, color, 0, h + 0.199, z - 0.02);
    k.box(w * 0.66, 0.05, 0.01, '#ffe08a', 0, h + 0.1, z + 0.082);
    for (const s of [-1, 1]) k.rod(0.006, 0.006, 0.2, '#ffffff', s * w * 0.46, h + 0.049, z + 0.1).box(0.075, 0.05, 0.006, color, s * w * 0.46 + 0.04, h + 0.19, z + 0.1);
    top = h + 0.23;
  }
  if (size > 1) {
    // Átrio
    const tall = top + 0.07;
    k.box(0.2, tall, 0.2, '#6fa9c0', 0, 0.014, z + 0.05).box(0.235, 0.026, 0.235, color, 0, tall + 0.01, z + 0.05);
    for (const x of [-0.05, 0, 0.05]) k.box(0.006, tall - 0.01, 0.204, '#ffffff', x, 0.014, z + 0.05);
    for (let y = 0.1; y < tall - 0.04; y += 0.08) k.box(0.206, 0.006, 0.206, '#ffffff', 0, y, z + 0.05);
    top = tall + 0.04;
    if (size === 3) {
      k.add(new THREE.SphereGeometry(0.1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), '#8fd0e6', 0, top - 0.005, z + 0.05);
      top += 0.09;
    }
    for (const s of [-1, 1]) if (size === 2) k.box(0.08, 0.04, 0.09, '#b9c0c0', s * w * 0.33, h + 0.048, z - 0.04);
  }
  // Carros no estacionamento
  for (const [x, c] of ([[-0.18, '#d8553d'], [0.32, '#3f77b8'], [-0.36, '#e0b13a']] as const).slice(0, size)) k.box(0.1, 0.028, 0.05, c, x, 0.02, z + 0.19).box(0.055, 0.024, 0.044, '#25343a', x, 0.046, z + 0.19);
  g.add(k.build());
  const bag = new Kit().box(0.11, 0.11, 0.05, color, 0, -0.055, 0).box(0.112, 0.02, 0.052, '#ffffff', 0, -0.03, 0).add(new THREE.TorusGeometry(0.03, 0.006, 6, 14, Math.PI), '#ffffff', 0, 0.055, 0).build();
  bag.scale.setScalar(0.85 + size * 0.15);
  moving(g, bag, (o, t) => {
    o.position.set(0, top + 0.13 + Math.sin(t * 1.5) * 0.012, z + 0.05);
    o.rotation.y = t * 0.9;
  });
}
