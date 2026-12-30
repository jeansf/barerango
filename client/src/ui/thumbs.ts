import { PIECE } from '../theme.ts';
import { picture } from '../world/portraits.ts';
import { h } from './dom.ts';

const urls = new Map<string, string>();

export function portrait(kind: number, seat: number) {
  const key = `${kind}/${seat}`;
  if (!urls.has(key)) urls.set(key, picture(kind, seat).toDataURL());
  return h('img', { src: urls.get(key), alt: PIECE[kind], draggable: 'false' });
}
