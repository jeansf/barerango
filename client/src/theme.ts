/** Cor de cada lugar na mesa: base do peão, plaquetas e telhados. */
export const PLAYER = ['#d9a21b', '#9450b0', '#2f8f57', '#2f74bf', '#cf4436', '#3f4a52'];
/** As mesmas cores, escuras o bastante para texto sobre branco. */
export const PLAYER_TEXT = ['#8a6200', '#8f2fb0', '#17733c', '#1264b8', '#b3291c', '#343e45'];
/** Peões à escolha, na ordem de `world/pieces.ts`. A cor da base é a do jogador. */
export const PIECE = ['Brasília amarela', 'Lobo-guará', 'Capivara', 'Político', 'Ema', 'Peba', 'Catedral', 'Torre de TV', 'Onça do Cerrado', 'Mendigo', 'Flávio Hipotético', 'Chifrudo'];
/** Do bairro mais barato ao mais caro. */
export const GROUP = ['#4f8f34', '#b9791a', '#c4562e', '#b83a68', '#7343a6', '#2f5fae', '#12806f', '#47535f'];
export const MALL = '#8fa3a7';
/** Os mesmos valores de `engine/src/board.rs`; `server.test.ts` confere. */
export const FEES = { salary: 250, bail: 200, ride: 100, host: 100, stake: 150 };
/** Sorte ou Azar: turquesa e magenta, que não são de nenhum jogador. */
export const LUCK = { good: '#12a39c', goodLight: '#8fe0da', goodDeep: '#0a716c', bad: '#d6337c', badLight: '#f5a9c8', badDeep: '#a01c58' };
export const INK = '#14242b';
export const PETROL = '#0d4046';
export const FONT = '"Archivo Variable", system-ui, sans-serif';

export const money = (v: number) => `${v < 0 ? '−' : ''}R$ ${Math.abs(v).toLocaleString('pt-BR')}`;
