/**
 * Medidas do tabuleiro, em unidades da cena (uns 6 cm cada).
 * A câmera olha da diagonal, com a Partida no vértice de baixo. Cada casa é desenhada com o
 * "alto" para longe dela, para que os quatro lados sejam lidos sem girar a cabeça.
 */
export const CORNER = 1.6;
export const SIDE = CORNER * 2 + 7;
export const HALF = SIDE / 2;
export const TOP = 0.2;
const S = Math.SQRT1_2;

export const isCorner = (i: number) => i % 8 === 0;
const side = (i: number) => Math.floor(i / 8);
/** Nos dois lados do fundo, a borda externa é o alto da casa. */
const flipped = (i: number) => side(i) === 1 || side(i) === 2;

export function center(i: number): [number, number] {
  const j = i % 8;
  let [x, z] = j === 0 ? [HALF - CORNER / 2, HALF - CORNER / 2] : [HALF - CORNER - (j - 0.5), HALF - CORNER / 2];
  for (let k = 0; k < side(i); k++) [x, z] = [-z, x];
  return [x, z];
}

/** Giro da casa em torno de Y. Nos cantos, o alto aponta para o vértice do fundo da tela. */
export const spin = (i: number) => (isCorner(i) ? Math.PI / 4 : (-side(i) * Math.PI) / 2 + (flipped(i) ? Math.PI : 0));
/** Direção em que a peça anda ao passar pela casa. */
export const heading = (i: number) => (-side(i) * Math.PI) / 2;

/** Ponto da mesa a (dx, dz) do centro da casa: +x é a direita e +z é o pé dela. */
export function at(i: number, dx = 0, dz = 0): [number, number] {
  const [x, z] = center(i);
  const a = spin(i);
  return [x + dx * Math.cos(a) + dz * Math.sin(a), z - dx * Math.sin(a) + dz * Math.cos(a)];
}

/** Ponto do miolo visto da tela: u para a direita, v para baixo. */
export const screen = (u: number, v: number): [number, number] => [(u + v) * S, (v - u) * S];

export function tileAt(x: number, z: number): number | null {
  if (Math.abs(x) > HALF || Math.abs(z) > HALF) return null;
  for (let s = 0; s < 4; s++) {
    if (z > HALF - CORNER && x > -HALF + CORNER) {
      const j = x > HALF - CORNER ? 0 : Math.floor(HALF - CORNER - x) + 1;
      return s * 8 + Math.min(j, 7);
    }
    [x, z] = [z, -x];
  }
  return null;
}
