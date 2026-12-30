import type { GameEvent, GameState } from './types.ts';

/** Duração das animações, em ms. O servidor usa para não atropelar o que os jogadores veem. */
export const STEP_MS = 170;
/** Com os dados parados, a casa de destino acende antes de o peão sair. */
export const AIM_MS = 320;
/** Sorte ou Azar: a carta sai do monte até a frente da tela, todos leem e ela volta. */
export const CARD_MS = { pick: 1700, read: 5000, back: 700 };
/** O dinheiro voando de um jogador para o outro, ou do Banco Central. */
export const PAY_MS = 1000;

/** Alguém chegou à Copa do Mundo: festa no estádio, com fogos. */
export const CUP_MS = 3800;
export const CUP_TILE = 16;

/** Festa de quem fechou um grupo de cor. */
export const MONOPOLY_MS = 3200;

export function duration(ev: GameEvent): number {
  switch (ev.e) {
    case 'dice': return 2600;
    case 'move': return AIM_MS + Math.min(Math.abs(ev.n), 12) * STEP_MS + 250 + ((ev.from + ev.n + 32) % 32 === CUP_TILE ? CUP_MS : 0);
    case 'jail': return 1100;
    case 'ride': return 1900;
    case 'takeover': return 1500;
    case 'host': return 1800;
    case 'quake': return 3000;
    case 'fire': return 2800;
    case 'dark':
    case 'party': return 2000;
    case 'bet': return 1800;
    case 'monopoly': return MONOPOLY_MS + 200;
    case 'card': return CARD_MS.pick + CARD_MS.read + CARD_MS.back + 200;
    case 'duel': return 1500;
    case 'clash': return 1700;
    case 'kept': return 1500;
    case 'out': return ev.owed ? 2800 : 500;
    case 'skip': return ev.short ? 1700 : 0;
    case 'rent':
    case 'tax': return 1700;
    case 'buy':
    case 'build':
    case 'deal':
    case 'salary':
    case 'gift':
    case 'paid': return PAY_MS + 100;
    case 'free':
    case 'sell':
    case 'stay': return 500;
    case 'turn': return 350;
    default: return 0;
  }
}

/** O turno acabou e não resta escolha: a vez passa sozinha. */
export const passing = (s: GameState) => s.phase.k === 'end' && !s.trade && !s.can.trade.length;

export const total = (events: GameEvent[]) => events.reduce((ms, ev) => ms + duration(ev), 0);
