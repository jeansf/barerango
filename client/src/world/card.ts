import type { Tile } from '../../../shared/types.ts';
import { FONT, INK, LUCK, money, PLAYER, PLAYER_TEXT } from '../theme.ts';
import { icon } from './board.ts';
import { drawOmen, type Omen } from './omen.ts';
import { picture } from './portraits.ts';

/** Largura e altura da carta: a mesma proporção na mesa e na frente da tela. */
export const CARD = { w: 0.64, h: 0.9 };
const W = 640;
const H = 900;

/** Quebra o texto em linhas que cabem em `max`. */
function wrap(c: CanvasRenderingContext2D, text: string, max: number) {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && c.measureText(`${last} ${word}`).width <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** Frente da carta: quem tirou, se foi sorte ou azar, o que aconteceu e o valor. */
export function paintCard(ev: { good: boolean; text: string; v: number; art: Omen }, name: string, pawn: number, seat: number) {
  const el = document.createElement('canvas');
  el.width = W;
  el.height = H;
  const c = el.getContext('2d')!;
  const tone = ev.good ? LUCK.good : LUCK.bad;
  const deep = ev.good ? LUCK.goodDeep : LUCK.badDeep;
  c.fillStyle = '#fbf7ec';
  c.fillRect(0, 0, W, H);
  c.fillStyle = tone;
  c.beginPath();
  c.roundRect(28, 28, W - 56, H - 56, 34);
  c.fill();
  c.fillStyle = '#fffaf0';
  c.beginPath();
  c.roundRect(48, 232, W - 96, H - 280, 22);
  c.fill();
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.fillStyle = '#ffffff';
  c.font = `850 expanded 116px ${FONT}`;
  c.fillText(ev.good ? 'SORTE!' : 'AZAR!', W / 2, 172, W - 120);
  c.save();
  if (ev.art === 'luck') {
    c.translate(W / 2, 330);
    c.scale(330, 330);
    icon(c, { kind: 'luck' } as Tile);
  } else {
    c.translate(W / 2, 336);
    c.scale(1.75, 1.75);
    drawOmen(c, ev.art);
  }
  c.restore();

  let px = 56;
  let lines: string[] = [];
  for (; px > 34; px -= 4) {
    c.font = `650 ${px}px ${FONT}`;
    lines = wrap(c, ev.text, W - 150);
    if (lines.length * px * 1.2 <= 215) break;
  }
  c.fillStyle = INK;
  const mid = ev.v ? 540 : 575;
  lines.forEach((l, k) => c.fillText(l, W / 2, mid + (k - (lines.length - 1) / 2) * px * 1.2 + px * 0.35));
  if (ev.v) {
    c.fillStyle = ev.v > 0 ? '#1f7a48' : deep;
    c.font = `850 84px ${FONT}`;
    c.fillText(`${ev.v > 0 ? '+' : ''}${money(ev.v)}`, W / 2, 716, W - 130);
  }
  // Rodapé com o dono da carta
  c.fillStyle = PLAYER_TEXT[seat];
  c.beginPath();
  c.roundRect(48, 752, W - 96, 100, [0, 0, 22, 22]);
  c.fill();
  c.font = `750 46px ${FONT}`;
  const wide = Math.min(c.measureText(name).width, W - 250);
  const x = (W - wide - 96) / 2;
  c.fillStyle = '#fffaf0';
  c.beginPath();
  c.arc(x + 40, 802, 42, 0, 7);
  c.fill();
  c.lineWidth = 6;
  c.strokeStyle = PLAYER[seat];
  c.stroke();
  c.drawImage(picture(pawn, seat), x + 4, 766, 72, 72);
  c.textAlign = 'left';
  c.fillStyle = '#ffffff';
  c.fillText(name, x + 96, 818, W - 250);
  return el;
}
