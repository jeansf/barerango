export type Kind = 'start' | 'lot' | 'mall' | 'luck' | 'tax' | 'jail' | 'cup' | 'station';

export interface Tile {
  kind: Kind;
  name: string;
  sub: string;
  group: number;
  price: number;
  build: number;
  rent: number[];
}

export interface Player {
  name: string;
  money: number;
  pos: number;
  jail: number;
  passes: number;
  /** Pode viajar na próxima jogada. */
  ticket: boolean;
  laps: number;
  /** Quanto por cento do próximo aluguel vai pagar; 100 é o normal. */
  share: number;
  out: boolean;
}

export interface Deed {
  owner: number | null;
  level: number;
  /** 0, ou o número da Copa sediada aqui. Só um imóvel é sede por vez. */
  cups: number;
  party: boolean;
  /** Sem luz, e sem aluguel, até começar esta rodada. */
  dark: number;
}

/** Cartas em que se escolhe um imóvel no tabuleiro. */
export type Pick = 'quake' | 'fire' | 'dark' | 'house' | 'party';

export type Phase =
  | { k: 'roll' }
  | { k: 'buy'; tile: number }
  | { k: 'build'; tile: number }
  | { k: 'takeover'; tile: number; cost: number }
  /** Melhor de três nos dados. `wins`: rodadas de quem quer o imóvel e do dono; `thrown`: soma do primeiro nesta rodada. */
  | { k: 'duel'; tile: number; cost: number; wins: [number, number]; thrown: number | null }
  | { k: 'host' }
  | { k: 'pick'; card: Pick }
  /** Escolhe quem vai para o Na Hora. */
  | { k: 'blame' }
  /** Par ou ímpar. */
  | { k: 'bet' }
  | { k: 'debt'; amount: number; to: number | null }
  | { k: 'end' }
  | { k: 'over'; winner: number };

export interface Trade {
  from: number;
  to: number;
  give: number[];
  take: number[];
  /** Positivo: quem propõe paga. Negativo: quem propõe recebe. */
  cash: number;
}

export type Goal = 'malls' | 'side' | 'groups';

export interface GameState {
  players: Player[];
  net: number[];
  deeds: Deed[];
  rent: number[];
  value: number[];
  boost: number[];
  /** Quanto a próxima Copa multiplica o aluguel da sede. */
  cup: number;
  turn: number;
  actor: number;
  round: number;
  maxRounds: number;
  phase: Phase;
  dice: [number, number];
  /** Duplas seguidas neste turno, e se a última dá direito a jogar de novo. */
  doubles: number;
  again: boolean;
  trade: Trade | null;
  tradesLeft: number;
  /** A sala permite negociar. */
  trading: boolean;
  /** Vender a sede tira a Copa do terreno. */
  cupLeaves: boolean;
  /** Número da última Copa que saiu de um terreno vendido. */
  lastCup: number;
  /** Nível máximo que o jogador da vez pode erguer onde está. */
  cap: number;
  /** `trade`: o imóvel em que se acabou de cair, se dá para negociá-lo com o dono. */
  can: Record<'host' | 'ride' | 'trade' | 'pick' | 'blame', number[]>;
  /** Por jogador, os imóveis que faltam para vencer na hora. */
  close: [Goal, number][][];
}

export type GameEvent =
  | { e: 'dice'; p: number; a: number; b: number; s: number; duel?: boolean }
  | { e: 'move'; p: number; from: number; n: number }
  | { e: 'salary'; p: number; v: number }
  | { e: 'buy' | 'build'; p: number; tile: number; level: number; v: number }
  /** `p` quer o imóvel de `to` e vai disputá-lo nos dados. */
  | { e: 'duel'; p: number; to: number; tile: number; v: number }
  /** Fim de uma rodada da disputa; `won` nulo é empate. */
  | { e: 'clash'; p: number; to: number; won: number | null; sums: [number, number]; wins: [number, number] }
  | { e: 'takeover'; p: number; to: number; tile: number; v: number }
  /** O dono ganhou a disputa. */
  | { e: 'kept'; p: number; to: number; tile: number }
  /** `from`: a sede anterior, que deixa de valer. */
  | { e: 'host'; p: number; tile: number; from: number | null; boost: number; v: number }
  /** Fechou um grupo de cor inteiro. */
  | { e: 'monopoly'; p: number; tiles: number[] }
  | { e: 'ticket'; p: number }
  | { e: 'ride'; p: number; from: number; tile: number; v: number }
  /** `short`: não tinha dinheiro para comprar. */
  | { e: 'skip'; p: number; tile: number; short?: boolean }
  /** `forced`: desapropriado por uma carta. */
  | { e: 'sell'; p: number; tile: number; v: number; forced?: boolean }
  | { e: 'cupLeft'; p: number; tile: number; boost: number }
  /** `share`: quanto por cento do aluguel foi cobrado. */
  | { e: 'rent'; p: number; to: number; tile: number; v: number; share: number }
  /** Cartas sobre um imóvel de `to`. */
  | { e: 'quake'; p: number; to: number; tile: number }
  | { e: 'fire'; p: number; to: number; tile: number; level: number }
  | { e: 'dark'; p: number; to: number; tile: number; v: number }
  | { e: 'party'; p: number; tile: number }
  | { e: 'bet'; p: number; even: boolean; won: boolean; v: number }
  /** `p` dá `v` a cada um. */
  | { e: 'gift'; p: number; to: number[]; v: number }
  | { e: 'tax'; p: number; tile: number; v: number }
  | { e: 'card'; p: number; good: boolean; text: string; v: number; art: Pick | 'luck' | 'coupon' | 'queue' | 'bet' }
  | { e: 'jail'; p: number; from: number }
  | { e: 'stay'; p: number }
  | { e: 'free'; p: number; how: 'bail' | 'pass' | 'double' | 'third'; v?: number }
  | { e: 'debt' | 'paid'; p: number; to: number | null; v: number }
  | { e: 'offer' | 'noDeal' | 'withdrawn'; p: number; to: number }
  | { e: 'deal'; p: number; to: number; give: number[]; take: number[]; cash: number }
  /** `owed`: a dívida que derrubou o jogador; `v`: quanto dela o credor recebeu. */
  | { e: 'out'; p: number; to: number | null; v: number; owed: number }
  | { e: 'turn'; p: number; round: number }
  | { e: 'over'; winner: number; why: Goal | 'last' | 'rounds' };

export type Action =
  | { a: 'roll' | 'bail' | 'usePass' | 'skip' | 'pay' | 'end' | 'accept' | 'reject' | 'cancel' | 'resign' }
  | { a: 'buy' | 'build'; houses: number }
  | { a: 'host' | 'ride' | 'pick'; tile: number }
  | { a: 'blame'; to: number }
  | { a: 'bet'; even: boolean }
  /** Vende ao banco; se cobrir a dívida, ela é paga em seguida. */
  | { a: 'sell'; tiles: number[] }
  | { a: 'offer'; to: number; give: number[]; take: number[]; cash: number };

export interface Outcome {
  events: GameEvent[];
  state: GameState;
}

export interface Options {
  cash: number;
  /** 0 = até sobrar um. */
  maxRounds: number;
  /** Segundos por decisão. */
  turnTime: number;
  /** 1 permite negociar o imóvel em que se cai. */
  trade: number;
  /** 1: quem vende a sede tira a Copa do terreno, e a próxima continua a contagem. */
  cupLeaves: number;
}

export const CHOICES = {
  cash: [1000, 1500, 2000, 3000],
  maxRounds: [20, 40, 60, 0],
  turnTime: [30, 60, 90],
  trade: [0, 1],
  cupLeaves: [1, 0],
} satisfies Record<keyof Options, number[]>;

export const DEFAULTS: Options = { cash: 2000, maxRounds: 40, turnTime: 60, trade: 0, cupLeaves: 1 };

/** Lugares na mesa. */
export const MAX_SEATS = 6;

/** Quantos peões há para escolher; a lista está em `client/src/theme.ts`. */
export const PAWNS = 12;

export interface Seat {
  name: string;
  pawn: number;
  bot: boolean;
  online: boolean;
  /** Desistiu do lugar no meio da partida; o computador termina por ele. */
  gone: boolean;
}

export interface RoomInfo {
  code: string;
  seats: Seat[];
  /** Lugar de quem recebe a mensagem; -1 para espectador. */
  you: number;
  host: number;
  /** Nomes de quem está assistindo. */
  watchers: string[];
  playing: boolean;
  options: Options;
}

export interface RoomSummary {
  code: string;
  players: string[];
  /** Peões já escolhidos por pessoas; os do computador podem ser trocados. */
  taken: number[];
  watchers: number;
  playing: boolean;
  round: number;
}

export type ClientMsg =
  /** `code`: só interessa esta sala. */
  | { t: 'list'; code?: string }
  | { t: 'create'; name: string; token: string }
  | { t: 'join'; code: string; name: string; token: string; watch?: boolean; pawn?: number }
  | { t: 'leave' }
  | { t: 'sit' }
  | { t: 'pawn'; pawn: number }
  | { t: 'addBot' }
  | { t: 'kick'; seat: number }
  | { t: 'options'; options: Partial<Options> }
  | { t: 'start' }
  /** Fim de jogo: todos voltam ao lobby da mesma sala, aberta a mais gente. */
  | { t: 'again' }
  /** Ainda estou aqui, escolhendo: vale o tempo cheio da jogada. */
  | { t: 'hold' }
  /** Chacoalhando o copo: por onde ele passou, em pares x, z a partir do lugar dele. `null`: largou sem lançar. */
  | { t: 'shake'; path: number[] | null }
  | { t: 'act'; action: Action };

export type ServerMsg =
  | { t: 'rooms'; rooms: RoomSummary[] }
  | { t: 'room'; room: RoomInfo }
  | { t: 'left'; reason?: string }
  /** `wait`: milissegundos até a jogada automática. */
  | { t: 'game'; events: GameEvent[]; state: GameState; wait: number }
  /** Quem está na vez está chacoalhando o copo. */
  | { t: 'shake'; path: number[] | null }
  | { t: 'error'; text: string };
