/** Desenhos das opções. Só formas fixas daqui: nenhum texto de jogador entra no SVG. */
const house = (x: number, y: number, s: number, c: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-9 0v-11h18V0z" fill="#fff" stroke="#3c474a" stroke-width="1.1"/><path d="M-12-10 0-21l12 11z" fill="${c}" stroke="#3c474a" stroke-width="1.1" stroke-linejoin="round"/><path d="M-2.500 0v-6h5v6z" fill="#3c474a"/></g>`;
const ground = '<path d="M6 34 32 24l26 10-26 10z" fill="#a9b28a" stroke="#3c474a" stroke-width="1.1" stroke-linejoin="round"/>';

const ART = {
  lot: (c: string) => `${ground}<path d="M32 34V12" stroke="#3c474a" stroke-width="2"/><path d="M32 11h15l-4 5 4 5H32z" fill="${c}" stroke="#3c474a" stroke-width="1.1" stroke-linejoin="round"/>`,
  h1: (c: string) => ground + house(32, 37, 1.1, c),
  h2: (c: string) => ground + house(21, 35, 0.95, c) + house(43, 37, 0.95, c),
  h3: (c: string) => ground + house(32, 30, 0.85, c) + house(17, 37, 0.85, c) + house(47, 38, 0.85, c),
  hotel: (c: string) => `${ground}<path d="M19 38V8h16v30zM35 38V18h12v20z" fill="#fff" stroke="#3c474a" stroke-width="1.1"/><path d="M17 8h20M34 18h15" stroke="${c}" stroke-width="5"/><path d="M23 16h8M23 22h8M23 28h8M39 25h4M39 31h4" stroke="#3c474a" stroke-width="2.400"/>`,
  mall: (c: string) => `<path d="M14 17h36l3 27H11z" fill="${c}" stroke="#3c474a" stroke-width="1.1" stroke-linejoin="round"/><path d="M23 22v-6a9 9 0 0 1 18 0v6" fill="none" stroke="#3c474a" stroke-width="2.600"/>`,
  key: (c: string) => `<circle cx="20" cy="24" r="11" fill="${c}" stroke="#3c474a" stroke-width="1.1"/><circle cx="17" cy="24" r="3.500" fill="#fff" stroke="#3c474a" stroke-width="1.1"/><path d="M31 21h25v6h-4v6h-6v-6H31z" fill="${c}" stroke="#3c474a" stroke-width="1.1" stroke-linejoin="round"/>`,
  walk: () => '<path d="M10 27h34M34 15l12 12-12 12" fill="none" stroke="#546a71" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
  dice: () => '<g stroke="#3c474a" stroke-width="1.1"><rect x="9" y="16" width="24" height="24" rx="5" fill="#fff" transform="rotate(-10 21 28)"/><rect x="33" y="11" width="24" height="24" rx="5" fill="#fff" transform="rotate(12 45 23)"/></g><g fill="#3c474a"><circle cx="16" cy="24" r="2.300"/><circle cx="21" cy="28" r="2.300"/><circle cx="26" cy="32" r="2.300"/><circle cx="40" cy="17" r="2.300"/><circle cx="50" cy="29" r="2.300"/></g>',
  bus: () => '<path d="M7 14a4 4 0 0 1 4-4h42a4 4 0 0 1 4 4v23H7z" fill="#fff" stroke="#3c474a" stroke-width="1.1"/><path d="M7 27h50v6H7z" fill="#d96a2b"/><path d="M12 15h9v8h-9zM24 15h9v8h-9zM36 15h9v8h-9zM48 15h9v8h-9z" fill="#8fb8c9" stroke="#3c474a" stroke-width="1.1"/><circle cx="18" cy="38" r="5" fill="#3c474a"/><circle cx="46" cy="38" r="5" fill="#3c474a"/><circle cx="18" cy="38" r="2" fill="#fff"/><circle cx="46" cy="38" r="2" fill="#fff"/>',
  cup: () => '<path d="M20 8h24v9c0 9-5 14-12 14S20 26 20 17z" fill="#d3ad55" stroke="#3c474a" stroke-width="1.1"/><path d="M20 11h-8c0 8 3 12 9 12M44 11h8c0 8-3 12-9 12" fill="none" stroke="#3c474a" stroke-width="2"/><path d="M29 31h6v7h7v5H22v-5h7z" fill="#b98f3c" stroke="#3c474a" stroke-width="1.1" stroke-linejoin="round"/>',
  cash: () => '<rect x="8" y="13" width="48" height="26" rx="3" fill="#9ab8a0" stroke="#3c474a" stroke-width="1.1"/><circle cx="32" cy="26" r="7" fill="#fff" stroke="#3c474a" stroke-width="1.1"/><path d="M14 19h5M45 33h5" stroke="#3c474a" stroke-width="2"/>',
  pass: () => '<path d="M14 8h36v36l-6-4-6 4-6-4-6 4-6-4-6 4z" fill="#fff" stroke="#3c474a" stroke-width="1.1" stroke-linejoin="round"/><path d="M21 17h22M21 24h22M21 31h12" stroke="#546a71" stroke-width="2.600"/>',
};
export type Art = keyof typeof ART;

export function art(name: Art, color = '#d3ad55') {
  const el = document.createElement('span');
  el.className = 'art';
  el.innerHTML = `<svg viewBox="0 0 64 48" aria-hidden="true">${ART[name](color)}</svg>`;
  return el;
}
