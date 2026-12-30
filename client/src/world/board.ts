import type { Tile } from '../../../shared/types.ts';
import { FEES, FONT, INK, LUCK, money, PETROL } from '../theme.ts';
import { center, CORNER, HALF, isCorner, SIDE } from './layout.ts';

export type Ctx = CanvasRenderingContext2D;

const PAPER = '#f5f3ec';
const LINE = '#a9a79c';
const SOFT = '#55646a';
export const BAND = 0.36;

/** Desenha o miolo e os cantos; as outras casas são de `terrain.ts`. Uma unidade da cena = `size / SIDE` pixels. */
export function paintBoard(tiles: Tile[], size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.scale(size / SIDE, size / SIDE);
  c.translate(HALF, HALF);
  plan(c);
  tiles.forEach((tile, i) => {
    if (!isCorner(i)) return;
    c.save();
    c.translate(...center(i));
    corner(c, tile);
    c.restore();
  });
  return canvas;
}

export function text(c: Ctx, s: string, y: number, px: number, max: number, style = '600 condensed', x = 0) {
  // O canvas não aceita corpo menor que 1 px, daí a escala.
  c.save();
  c.translate(x, y);
  c.scale(0.01, 0.01);
  c.font = `${style} ${px * 100}px ${FONT}`;
  const w = c.measureText(s).width / 100;
  if (w > max) c.scale(max / w, max / w);
  c.fillText(s, 0, 0);
  c.restore();
}

export const stroke = (c: Ctx, color: string, w = 0.045) => {
  c.strokeStyle = color;
  c.lineWidth = w;
  c.lineJoin = c.lineCap = 'round';
};

/** Contorno do Lago Paranoá em coordenadas da tela (u, v): dois braços em volta da península da Esplanada. */
export function shore(c: Pick<Ctx, 'beginPath' | 'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath'>) {
  c.beginPath();
  c.moveTo(-5, -5);
  c.lineTo(-4.9, -0.1);
  c.bezierCurveTo(-4.2, -0.25, -3.9, -0.45, -3.4, -0.55);
  c.bezierCurveTo(-2.7, -0.7, -2.2, -1.05, -1.8, -1.4);
  c.bezierCurveTo(-1.3, -1.85, -1.4, -2.4, -1.22, -2.85);
  c.bezierCurveTo(-1, -3.45, -0.6, -3.88, 0, -3.88);
  c.bezierCurveTo(0.6, -3.88, 1, -3.45, 1.22, -2.85);
  c.bezierCurveTo(1.4, -2.4, 1.3, -1.85, 1.8, -1.4);
  c.bezierCurveTo(2.2, -1.05, 2.7, -0.7, 3.4, -0.55);
  c.bezierCurveTo(3.9, -0.45, 4.2, -0.25, 4.9, -0.1);
  c.lineTo(5, -5);
  c.closePath();
}

/** O Plano Piloto visto de cima, com as asas abertas e o Lago Paranoá ao fundo. */
function plan(c: Ctx) {
  const r = HALF - CORNER;
  c.save();
  c.beginPath();
  c.rect(-r, -r, r * 2, r * 2);
  c.clip();
  c.fillStyle = '#e3cda0';
  c.fillRect(-r, -r, r * 2, r * 2);
  c.rotate(-Math.PI / 4);

  // Papel de mapa, com um pouco de cerrado.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 150; k++) {
    const x = (rnd() - 0.5) * 10;
    const y = (rnd() - 0.5) * 10;
    c.fillStyle = rnd() < 0.5 ? '#d3b985' : '#b9c486';
    c.beginPath();
    c.ellipse(x, y, 0.03 + rnd() * 0.09, 0.03 + rnd() * 0.06, 0, 0, 7);
    c.fill();
  }

  // Lago com os dois braços.
  const lake = () => shore(c);
  lake();
  const deep = c.createLinearGradient(0, -4.6, 0, -1);
  deep.addColorStop(0, '#1d86c4');
  deep.addColorStop(1, '#49b8e0');
  c.fillStyle = deep;
  c.fill();
  stroke(c, '#f6ecd2', 0.07);
  c.stroke();
  c.save();
  lake();
  c.clip();
  stroke(c, 'rgba(255,255,255,.2)', 0.014);
  for (let k = 0; k < 34; k++) {
    const x = (rnd() - 0.5) * 9;
    const y = -rnd() * 4.9;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + 0.1, y - 0.05, x + 0.2, y);
    c.stroke();
  }
  c.restore();

  // Gramado da Esplanada e os dois parques, um de cada lado do eixo.
  c.fillStyle = '#b7d083';
  c.beginPath();
  c.roundRect(-0.82, -3.4, 1.64, 2.5, 0.4);
  c.fill();
  for (const s of [-1, 1]) {
    c.save();
    c.translate(s * 2.62, 1.26);
    c.rotate(s * 0.12);
    c.fillStyle = '#9cc466';
    c.beginPath();
    c.ellipse(0, 0, 0.98, 0.5, 0, 0, 7);
    c.fill();
    stroke(c, '#efe3c2', 0.05);
    c.beginPath();
    c.ellipse(0, 0, 0.78, 0.35, 0, 0, 7);
    c.stroke();
    c.restore();
  }
  // Lago do Parque da Cidade
  c.fillStyle = '#49b8e0';
  c.beginPath();
  c.ellipse(-3.02, 1.3, 0.24, 0.12, 0.3, 0, 7);
  c.fill();
  // Acesso à ponte, saindo da Asa.
  stroke(c, '#6a6f6d', 0.13);
  c.beginPath();
  c.moveTo(1.22, -0.62);
  c.quadraticCurveTo(1.35, -1.05, 1.72, -1.42);
  c.stroke();
  stroke(c, '#e9dfc8', 0.012);
  c.setLineDash([0.09, 0.09]);
  c.stroke();
  c.setLineDash([]);

  // Asas: quatro faixas de superquadras de cada lado do Eixão.
  const wing = (t: number): [number, number, number] => {
    const x = t * 3.35;
    return [x, -0.75 + 0.62 * t * t * 1.9, Math.atan2(0.62 * 1.9 * 2 * t, 3.35)];
  };
  const road = (color: string, w: number) => {
    stroke(c, color, w);
    c.beginPath();
    for (let t = -1; t <= 1.001; t += 0.05) c.lineTo(...(wing(t).slice(0, 2) as [number, number]));
    c.stroke();
  };
  road('#8fbf5a', 1.06);
  road('#7fb04c', 0.98);
  for (let k = -8; k <= 8; k++) {
    if (k === 0) continue;
    const [x, y, a] = wing(k / 8.6);
    c.save();
    c.translate(x, y);
    c.rotate(a);
    for (const row of [-0.37, -0.17, 0.17, 0.37]) {
      c.fillStyle = '#a6d070';
      c.fillRect(-0.15, row - 0.08, 0.3, 0.16);
      c.fillStyle = '#f6f1e2';
      for (let b = 0; b < 3; b++) c.fillRect(-0.12 + b * 0.09, row - 0.055, 0.055, 0.04), c.fillRect(-0.12 + b * 0.09, row + 0.015, 0.055, 0.04);
    }
    c.restore();
  }
  road('#6a6f6d', 0.11);
  c.setLineDash([0.09, 0.09]);
  road('#e9dfc8', 0.012);
  c.setLineDash([]);

  // Eixo Monumental, do Congresso, à beira do lago, até a Praça do Cruzeiro.
  c.fillStyle = '#6a6f6d';
  c.fillRect(-0.27, -2.62, 0.54, 3.95);
  c.beginPath();
  c.arc(0, 1.3, 0.38, 0, 7);
  c.fill();
  c.fillStyle = '#8fbf5a';
  c.fillRect(-0.17, -2.62, 0.34, 3.75);
  c.beginPath();
  c.arc(0, 1.3, 0.26, 0, 7);
  c.fill();
  c.fillStyle = '#f6f1e2';
  c.fillRect(-0.025, 1.14, 0.05, 0.32);
  c.fillRect(-0.09, 1.21, 0.18, 0.05);
  c.fillStyle = '#6a6f6d';
  c.fillRect(-0.4, -0.86, 0.8, 0.22);

  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.fillStyle = PETROL;
  c.fillRect(-1.7, 1.78, 3.4, 0.86);
  c.fillStyle = PAPER;
  text(c, 'BARERANGÔ', 2.27, 0.4, 2.9, '750 expanded');
  c.fillStyle = '#d9c48f';
  text(c, 'Edição Brasília', 2.5, 0.16, 3, '500 normal');
  c.restore();
}

/** Nome em uma ou duas linhas, o que deixar a letra maior. */
export function title(c: Ctx, name: string, y: number, px: number, color: string) {
  const words = name.split(' ');
  // Quebra onde as duas linhas ficam mais parecidas.
  const longest = (k: number) => Math.max(words.slice(0, k).join(' ').length, words.slice(k).join(' ').length);
  let cut = 1;
  for (let k = 2; k < words.length; k++) if (longest(k) <= longest(cut)) cut = k;
  const lines = name.length > 9 && words.length > 1 ? [words.slice(0, cut).join(' '), words.slice(cut).join(' ')] : [name];
  c.fillStyle = color;
  lines.forEach((l, k) => text(c, l, y + k * px * 0.95, px, 0.86, '700 condensed'));
}

export function icon(c: Ctx, t: Tile) {
  c.scale(0.68, 0.68);
  c.beginPath();
  if (t.kind === 'luck') {
    // Flor de cinco pétalas: metade sorte, metade azar
    for (let n = 0; n < 10; n++) {
      const k = n % 5;
      const dry = n >= 5;
      c.save();
      c.beginPath();
      c.rect(dry ? 0 : -1, -1, 1, 2);
      c.clip();
      c.rotate((k * Math.PI * 2) / 5);
      c.fillStyle = dry ? (k % 2 ? LUCK.badDeep : LUCK.bad) : k % 2 ? LUCK.goodDeep : LUCK.good;
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(-0.24, -0.12, -0.16, -0.36, 0, -0.29);
      c.bezierCurveTo(0.16, -0.36, 0.24, -0.12, 0, 0);
      c.fill();
      c.restore();
    }
    c.fillStyle = '#fffaf0';
    c.beginPath();
    c.arc(0, 0, 0.065, 0, 7);
    c.fill();
  } else if (t.kind === 'tax') {
    c.fillStyle = '#fff';
    stroke(c, INK, 0.03);
    c.moveTo(-0.3, 0.02);
    c.lineTo(0, -0.27);
    c.lineTo(0.3, 0.02);
    c.lineTo(0.22, 0.02);
    c.lineTo(0.22, 0.26);
    c.lineTo(-0.22, 0.26);
    c.lineTo(-0.22, 0.02);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#a8442f';
    text(c, '%', 0.19, 0.27, 0.4, '800 normal');
  } else {
    // Sacola
    const color = { 'Taguatinga Shopping': '#b4603c', 'Recanto Shopping': '#6f5a9e', ParkShopping: '#2f7d58', Iguatemi: '#2a3338' }[t.name] ?? '#46699c';
    c.fillStyle = color;
    c.moveTo(-0.24, -0.1);
    c.lineTo(0.24, -0.1);
    c.lineTo(0.28, 0.27);
    c.lineTo(-0.28, 0.27);
    c.fill();
    stroke(c, color, 0.045);
    c.beginPath();
    c.arc(0, -0.1, 0.12, Math.PI, 0);
    c.stroke();
    stroke(c, PAPER, 0.03);
    c.beginPath();
    c.arc(0, -0.02, 0.12, 0, Math.PI);
    c.stroke();
  }
}

/** Nos cantos, a metade de trás fica livre para a maquete e o nome vai na frente. */
function corner(c: Ctx, t: Tile) {
  c.fillStyle = { start: '#f0c33e', jail: '#cbd6da', cup: '#93c25c', station: '#c3d3e2' }[t.kind as string] ?? PAPER;
  c.fillRect(-CORNER / 2, -CORNER / 2, CORNER, CORNER);
  c.strokeStyle = LINE;
  c.lineWidth = 0.014;
  c.strokeRect(-CORNER / 2, -CORNER / 2, CORNER, CORNER);
  c.rotate(-Math.PI / 4);
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.fillStyle = INK;
  const words = t.name.length > 9 ? t.name.split(/ (?=\S+$)/) : [t.name];
  if (words.length === 1) text(c, words[0].toUpperCase(), 0.42, 0.28, 1.35, '750 normal');
  else words.forEach((w, k) => text(c, w.toUpperCase(), 0.3 + k * 0.23, 0.225, 1.6 - 0.45 * k, '750 normal'));
  c.fillStyle = SOFT;
  if (words.length === 1) text(c, { start: `O BC paga ${money(FEES.salary)}`, station: 'Interestadual' }[t.kind as string] ?? 'Pegue a senha', 0.61, 0.135, t.kind === 'start' ? 1.02 : 0.9, '600 condensed');
}
