import { h } from './dom.ts';

/** Cédulas do real e a cor de cada uma. */
const NOTES: [worth: number, dark: string, light: string][] = [
  [200, '#6f675c', '#cfc8ba'],
  [100, '#1f7d97', '#a9dbe6'],
  [50, '#a3602a', '#eec796'],
  [20, '#b8860f', '#f7dc86'],
  [10, '#a93a35', '#f2aea2'],
  [5, '#6a479a', '#d0bbe8'],
  [2, '#2f5cae', '#b0c9f1'],
];

/** O menor número de cédulas para um valor, da maior para a menor. O 1 que sobrar não tem cédula. */
export function change(v: number): number[] {
  return NOTES.flatMap(([worth]) => {
    const n = Math.floor(v / worth);
    v -= n * worth;
    return Array<number>(n).fill(worth);
  });
}

/** O mesmo dinheiro em mais cédulas, para o monte ter volume: um pouco de cada, somando o valor certo. */
export function stash(v: number): number[] {
  const out: number[] = [];
  for (const worth of [200, 100, 50]) {
    const n = Math.floor((v * 0.6) / worth);
    v -= n * worth;
    out.push(...Array<number>(n).fill(worth));
  }
  return [...out, ...change(v)].sort((a, b) => b - a);
}

/** Desenho próprio, inspirado nas notas: guilhochê, efígie de louros e o valor. */
const FACE = new Map(NOTES.map(([worth, dark, light]) => {
  const waves = Array.from({ length: 9 }, (_, k) => `<path d="M0 ${k * 8 + 1}q17 -9 35 0t35 0 35 0 35 0"/>`).join('');
  const leaves = Array.from({ length: 5 }, (_, k) => `<ellipse cx="${98 + k * 4}" cy="${22 - Math.sin(k * 0.8) * 5}" rx="3.600" ry="1.700" transform="rotate(${-40 + k * 22} ${98 + k * 4} ${22 - Math.sin(k * 0.8) * 5})"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="260" viewBox="0 0 140 65"><defs><linearGradient id="g"><stop stop-color="${light}"/><stop offset=".5" stop-color="#fffdf4"/><stop offset="1" stop-color="${light}"/></linearGradient></defs>
<rect width="140" height="65" rx="3" fill="url(#g)"/><g fill="none" stroke="${dark}" stroke-width=".9" opacity=".4">${waves}</g>
<rect x="2.500" y="2.500" width="135" height="60" rx="2" fill="none" stroke="${dark}" stroke-width="3"/>
<ellipse cx="106" cy="33" rx="21" ry="25" fill="#fffdf4" stroke="${dark}" stroke-width="1.500"/>
<g fill="${dark}"><path d="M97 54c0-6 3-7 4-10-4-3-6-8-5-14 1-7 7-10 12-8 6 2 7 7 6 12l3 5-3 1c0 5-2 7-6 6 0 4 5 5 6 8z" opacity=".85"/>${leaves}</g>
<text x="9" y="43" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="${worth > 99 ? 33 : 37}" fill="${dark}" stroke="#fffdf4" stroke-width="4" paint-order="stroke">${worth}</text>
<text x="10" y="57" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="9" fill="${dark}">REAIS</text></svg>`;
  return [worth, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`];
}));

export const bill = (worth: number) => h('i', { class: 'bill', style: `background-image:${FACE.get(worth)!.replaceAll('"', "'")}` });

/** As mesmas faces como imagens já carregadas, para vestir as cédulas em 3D. */
export const faces = Promise.all([...FACE].map(async ([worth, url]) => {
  const img = new Image(560, 260);
  img.src = url.slice(5, -2);
  await img.decode();
  return [worth, img] as const;
})).then((list) => new Map(list));
