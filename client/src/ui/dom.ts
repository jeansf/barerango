type Child = Node | string | number | false | null | undefined;
type Props = Record<string, unknown> | null;

/** Junta nomes: "Eva, Caio e Duda"; depois de `max`, só conta. */
export const list = (names: string[], max = Infinity) => {
  const shown = names.length > max ? [...names.slice(0, max), `mais ${names.length - max}`] : names;
  return shown.length < 2 ? (shown[0] ?? '') : `${shown.slice(0, -1).join(', ')} e ${shown.at(-1)}`;
};

/** Cria um elemento. Texto sempre entra como texto: nomes de jogadores nunca viram HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') el.setAttribute('style', String(v));
    else if (k === 'value') (el as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.flat().filter((c): c is Node | string | number => c !== null && c !== undefined && c !== false && c !== '').map((c) => (typeof c === 'number' ? String(c) : c)));
  return el;
}

const PATHS: Record<string, string> = {
  sound: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11',
  mute: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5',
  camera: 'M4 7.500 12 3l8 4.500v9L12 21l-8-4.500zM4 7.500l8 4.500 8-4.500M12 12v9',
  help: 'M9 9a3 3 0 1 1 4.200 2.800c-.8.4-1.200 1-1.200 2.200M12 17.500v.1',
  exit: 'M14 4H5v16h9M10 12h11M17.500 8.500 21 12l-3.500 3.500',
  history: 'M12 7.500V12l3 2M4.500 12a7.500 7.500 0 1 0 2.400-5.500M4.500 4.500v3.500H8',
  close: 'M6 6l12 12M18 6 6 18',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
};

export function icon(name: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}

export const iconButton = (name: string, label: string, onclick: () => void) =>
  h('button', { class: 'tool', type: 'button', 'aria-label': label, title: label, onclick }, icon(name) as never);

let toastBox: HTMLElement | null = null;
export function toast(text: string) {
  toastBox ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status' }));
  const t = h('p', null, text);
  toastBox.append(t);
  setTimeout(() => t.remove(), 4000);
}

/** Janela sobre a mesa. Com `data-fixed`, só sai pelos botões de dentro. */
export function dialog(title: string, ...body: (Node | string)[]) {
  const d = h('dialog', { class: 'sheet modal' }, h('header', null, h('h2', null, title), iconButton('close', 'Fechar', () => d.close())), ...body);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => e.target === d && d.dataset.fixed === undefined && d.close());
  d.addEventListener('cancel', (e) => d.dataset.fixed !== undefined && e.preventDefault());
  document.body.append(d);
  d.showModal();
  return d;
}
