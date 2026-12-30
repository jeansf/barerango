/** Figura de cada carta de Sorte ou Azar, em formas simples numa área de 100 × 100 com o centro em (0, 0). */
export type Omen = 'luck' | 'quake' | 'fire' | 'dark' | 'house' | 'party' | 'coupon' | 'queue' | 'bet';

type Shape = [path: string, fill: string | null, line?: number];
const INK = '#2f3b41';
const HOUSE = (x: number, y: number, roof: string): Shape[] => [
  [`M${x - 16} ${y}v-20h32v20z`, '#fffaf0', 3], [`M${x - 22} ${y - 19}l22 -19 22 19z`, roof, 3], [`M${x - 5} ${y}v-12h10v12z`, INK]];
const DIE = (x: number, y: number, dots: number[][]): Shape[] => [
  [`M${x - 14} ${y - 18}h28q4 0 4 4v28q0 4 -4 4h-28q-4 0 -4 -4v-28q0 -4 4 -4z`, '#fffaf0', 3],
  ...dots.map(([a, b]): Shape => [`M${x + a * 9 + 3.4} ${y + b * 9}a3.4 3.4 0 1 1 -6.8 0a3.4 3.4 0 1 1 6.8 0z`, INK])];

const SHAPES: Record<Exclude<Omen, 'luck'>, Shape[]> = {
  quake: [['M-46 24h92v20h-92z', '#a4793f', 3], ['M2 22l-9 9 8 5 -7 9', null, 5], ['M-40 24l6 -23 -9 -1 24 -20 17 25 -9 -2 -7 24z', '#fffaf0', 3], ['M-43 0l24 -20 17 25z', '#c8442f', 3], ['M10 26l9 -21 31 11 -9 19z', '#fffaf0', 3], ['M12 5l25 -15 17 28z', '#c8442f', 3], ['M-30 -34l-6 -9M0 -32v-11M30 -30l7 -9', null, 4]],
  fire: [['M0 -46c6 16 27 24 27 52a27 27 0 0 1 -54 0c0 -13 7 -20 11 -29 4 5 6 8 7 13 7 -9 11 -20 9 -36z', '#ef6a24', 3], ['M1 -8c3 10 13 14 13 27a14 14 0 0 1 -28 0c0 -9 5 -12 7 -18 3 3 4 5 4 8 3 -5 5 -10 4 -17z', '#ffd24a']],
  dark: [['M0 -42a26 26 0 0 1 14 48v10h-28v-10a26 26 0 0 1 14 -48z', '#7e8a90', 3], ['M-12 22h24M-10 30h20M-5 38h10', null, 5], ['M-36 -36L36 36', null, 8], ['M-36 -36L36 36', '#c8442f', 4]],
  house: [...HOUSE(0, 22, '#2f9a58'), ['M-46 24h92v10h-92z', '#8fb06a', 3], ['M32 -36v20M22 -26h20', null, 6]],
  party: [['M-46 -26q46 26 92 0', null, 3], ['M-40 -23l13 4 -8 17z', '#e5402f', 2], ['M-20 -17l13 2 -7 17z', '#ffcf33', 2], ['M4 -15l13 -2 -5 18z', '#2f86d8', 2], ['M25 -18l13 -5 -3 19z', '#35a853', 2], ...HOUSE(0, 42, '#f0569b')],
  coupon: [['M-44 -24h88v14a10 10 0 0 0 0 20v14h-88v-14a10 10 0 0 0 0 -20z', '#ffd24a', 3], ['M-14 -24v48', null, 2], ['M2 12L26 -12', null, 5], ['M8 -9a5 5 0 1 1 -10 0a5 5 0 1 1 10 0z', INK], ['M30 9a5 5 0 1 1 -10 0a5 5 0 1 1 10 0z', INK], ['M-36 -8h14M-36 2h14', null, 3]],
  queue: [['M-26 -40h52v72l-9 -7 -9 7 -8 -7 -9 7 -8 -7 -9 7z', '#fffaf0', 3], ['M-14 -26h28', null, 4], ['M-13 -12h6v24M4 -12h10v11h-10v13h11', null, 5]],
  bet: [...DIE(-20, 6, [[-1, -1], [1, 1], [0, 0]]), ...DIE(22, -8, [[-1, -1], [1, 1], [-1, 1], [1, -1]])],
};

export function drawOmen(c: CanvasRenderingContext2D, omen: Exclude<Omen, 'luck'>) {
  c.lineJoin = c.lineCap = 'round';
  for (const [d, fill, line] of SHAPES[omen]) {
    const path = new Path2D(d);
    if (fill && (line !== 4 || omen !== 'dark')) {
      c.fillStyle = fill;
      c.fill(path);
    }
    if (!line) continue;
    c.lineWidth = line;
    c.strokeStyle = fill && line === 4 ? fill : INK;
    c.stroke(path);
  }
}
