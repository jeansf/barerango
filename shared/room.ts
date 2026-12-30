import type { ClientMsg, GameState, Options, Outcome, RoomInfo, RoomSummary, ServerMsg } from './types.ts';
import { CHOICES, DEFAULTS, MAX_SEATS, PAWNS } from './types.ts';
import { Engine, RuleError } from './engine.ts';
import { passing, total } from './pace.ts';

const MAX_WATCHERS = 50;
const BOT_NAMES = ['Dona Cida', 'Seu Valdir', 'Tia Neide', 'Dr. Otávio', 'Bia', 'Nando'];
/** Prazo de quem caiu ou já deixou o tempo estourar. */
const IDLE_MS = 8000;
/** Depois de lançar os dados a mesa espera menos por uma escolha. */
const CHOICE_MS = 20_000;
/** Sem nada a decidir, a vez passa sozinha depois desta pausa. */
const PASS_MS = 500;
const BOT_MS = 900;

export interface Client {
  name: string;
  token: string;
  send(msg: ServerMsg): void;
}

/** O que outra máquina precisa, além do estado da partida, para continuar a sala. */
export interface Save {
  seats: { name: string; pawn: number; token: string; bot: boolean; gone?: boolean }[];
  options: Options;
}

export const cleanName = (name: unknown) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Convidado';

interface Seat {
  name: string;
  pawn: number;
  token: string;
  bot: boolean;
  /** Desistiu no meio da partida: o lugar vaga quando ela acabar. */
  gone?: boolean;
  idle: boolean;
  client: Client | null;
}

export class Room {
  readonly code: string;
  private module: WebAssembly.Module;
  private speed: number;
  private seats: Seat[] = [];
  private watchers = new Set<Client>();
  private options: Options = { ...DEFAULTS };
  private host = 0;
  private engine: Engine | null = null;
  private state: GameState | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private due = 0;
  /** Quem precisa agir pediu o tempo cheio para esta decisão. */
  private held = false;
  /** Avisa quem hospeda a sala de que lugares ou opções mudaram. */
  changed: () => void = () => {};
  /** Desde quando não há ninguém conectado. */
  emptySince = Date.now();

  /** `speed` acelera os prazos nos testes. */
  constructor(code: string, module: WebAssembly.Module, { speed = 1 } = {}) {
    this.code = code;
    this.module = module;
    this.speed = speed;
  }

  get playing() {
    return this.engine !== null;
  }

  // ---- troca de anfitrião ----

  save(): Save {
    return { seats: this.seats.map(({ name, pawn, token, bot, gone }) => ({ name, pawn, token, bot, gone })), options: this.options };
  }

  /** Assume uma sala que estava em outra máquina. Todos começam desconectados; `host` é quem assume. */
  load(save: Save, state: GameState | null, host: string) {
    this.seats = save.seats.map((s) => ({ ...s, idle: false, client: null }));
    this.options = { ...DEFAULTS, ...save.options };
    this.host = Math.max(0, this.seats.findIndex((s) => s.token === host));
    if (!state) return;
    this.engine = new Engine(this.module);
    this.state = this.engine.resume(state).state;
    this.arm();
  }

  /** Na espera, tira quem não voltou depois da troca. */
  prune() {
    if (this.playing) return;
    for (let i = this.seats.length - 1; i >= 0; i--) if (!this.seats[i].client && !this.seats[i].bot) this.remove(i);
    this.update();
  }

  summary(): RoomSummary {
    return {
      code: this.code,
      players: this.seats.map((s) => s.name),
      taken: this.seats.filter((s) => !s.bot).map((s) => s.pawn),
      watchers: this.watchers.size,
      playing: this.playing,
      round: this.state?.round ?? 0,
    };
  }

  // ---- entrada e saída ----

  /** `pawn`: o peão pedido na entrada; se já tiver dono, fica o primeiro livre. */
  join(client: Client, watch: boolean, pawn?: number): string | null {
    const mine = this.seats.find((s) => !s.bot && s.token === client.token);
    if (mine) {
      const old = mine.client;
      mine.client = client;
      mine.idle = false;
      old?.send({ t: 'left', reason: 'Esta partida foi aberta em outra aba.' });
      this.arm();
    } else if (!watch && !this.playing && this.seats.length < MAX_SEATS) {
      this.seats.push({ name: this.unique(client.name), pawn: this.freePawn(), token: client.token, bot: false, idle: false, client });
      if (pawn !== undefined) this.take(this.seats.length - 1, pawn);
    } else {
      if (this.watchers.size >= MAX_WATCHERS) return 'A plateia desta sala está cheia.';
      this.watchers.add(client);
    }
    if (!this.seats[this.host]?.client) this.host = Math.max(0, this.seats.findIndex((s) => s.client));
    this.update();
    if (this.state) this.sendGame(client);
    return null;
  }

  /** `quit`: saiu por vontade própria; do contrário, só perdeu a conexão e pode voltar. */
  leave(client: Client, quit: boolean) {
    this.watchers.delete(client);
    const i = this.seats.findIndex((s) => s.client === client);
    if (i >= 0) {
      const seat = this.seats[i];
      seat.client = null;
      if (!this.playing) {
        this.remove(i);
      } else if (quit) {
        seat.bot = true;
        seat.gone = true;
        seat.token = '';
      }
      if (this.playing) this.arm();
    }
    if (!this.seats[this.host]?.client) {
      const next = this.seats.findIndex((s) => s.client);
      if (next >= 0) this.host = next;
    }
    this.update();
  }

  private remove(i: number) {
    this.seats.splice(i, 1);
    if (this.host > i) this.host--;
    else if (this.host === i) this.host = Math.max(0, this.seats.findIndex((s) => s.client));
  }

  /** Dá o peão ao lugar `me`, ou devolve o nome de quem já o tem. O computador cede o dele. */
  private take(me: number, pawn: number): string | null {
    if (!Number.isInteger(pawn) || pawn < 0 || pawn >= PAWNS) return null;
    const other = this.seats.find((s, i) => i !== me && s.pawn === pawn);
    if (other && !other.bot) return other.name;
    if (other) other.pawn = this.seats[me].pawn;
    this.seats[me].pawn = pawn;
    return null;
  }

  private freePawn() {
    for (let k = 0; ; k++) if (!this.seats.some((s) => s.pawn === k)) return k;
  }

  private unique(name: string) {
    let out = name;
    for (let n = 2; this.seats.some((s) => s.name === out); n++) out = `${name} ${n}`;
    return out;
  }

  close() {
    clearTimeout(this.timer);
    // Sem estado, a saída dos clientes não rearma o relógio.
    this.engine = null;
    this.state = null;
  }

  // ---- mensagens ----

  handle(client: Client, msg: ClientMsg) {
    const me = this.seats.findIndex((s) => s.client === client);
    const hostOnly = () => {
      if (me !== this.host || me < 0) throw new RuleError('Só o host da sala pode fazer isso.');
    };
    const lobbyOnly = () => {
      if (this.playing) throw new RuleError('A partida já começou.');
    };
    switch (msg.t) {
      case 'act': {
        if (me < 0) throw new RuleError('Espectadores não jogam.');
        if (!this.engine) throw new RuleError('A partida ainda não começou.');
        const out = this.engine.act(me, msg.action);
        this.seats[me].idle = false;
        this.publish(out);
        break;
      }
      case 'sit':
        lobbyOnly();
        if (me >= 0) break;
        if (this.seats.length >= MAX_SEATS) throw new RuleError('Todos os lugares estão ocupados.');
        this.watchers.delete(client);
        this.join(client, false);
        break;
      case 'pawn': {
        lobbyOnly();
        if (me < 0) break;
        const owner = this.take(me, msg.pawn);
        if (owner) throw new RuleError(`${owner} já escolheu esse peão.`);
        this.update();
        break;
      }
      case 'addBot': {
        hostOnly();
        lobbyOnly();
        if (this.seats.length >= MAX_SEATS) throw new RuleError('Todos os lugares estão ocupados.');
        const name = BOT_NAMES.find((n) => !this.seats.some((s) => s.name === n))!;
        this.seats.push({ name, pawn: this.freePawn(), token: '', bot: true, idle: false, client: null });
        this.update();
        break;
      }
      case 'kick': {
        hostOnly();
        lobbyOnly();
        const seat = this.seats[msg.seat];
        if (!seat || msg.seat === me) break;
        this.remove(msg.seat);
        seat.client?.send({ t: 'left', reason: 'Você foi removido da sala.' });
        this.update();
        break;
      }
      case 'options':
        hostOnly();
        lobbyOnly();
        for (const k of ['cash', 'maxRounds', 'turnTime', 'trade', 'cupLeaves'] as const) {
          const v = msg.options?.[k];
          if (v !== undefined && CHOICES[k].includes(v)) this.options[k] = v;
        }
        this.update();
        break;
      case 'start': {
        hostOnly();
        lobbyOnly();
        if (this.seats.length < 2) throw new RuleError('Falta gente: chame alguém ou adicione um jogador automático.');
        this.begin();
        break;
      }
      case 'hold':
        if (!this.state || me !== this.state.actor || this.held) break;
        this.held = true;
        this.seats[me].idle = false;
        this.arm();
        break;
      case 'shake': {
        if (!this.state || me < 0 || me !== this.state.actor || !['roll', 'duel'].includes(this.state.phase.k)) break;
        const { path } = msg;
        if (path !== null && !(Array.isArray(path) && path.length <= 32 && path.length % 2 === 0 && path.every(Number.isFinite))) break;
        this.broadcast({ t: 'shake', path }, client);
        break;
      }
      case 'again':
        hostOnly();
        if (this.state?.phase.k !== 'over') throw new RuleError('A partida ainda não acabou.');
        clearTimeout(this.timer);
        // Quem saiu ou caiu deixa o lugar livre.
        for (let i = this.seats.length - 1; i >= 0; i--) {
          const s = this.seats[i];
          if (s.gone || (!s.client && !s.bot)) this.remove(i);
        }
        this.engine = null;
        this.state = null;
        this.update();
        break;
    }
  }

  // ---- partida ----

  private begin() {
    this.engine = new Engine(this.module);
    const { cash, maxRounds, trade, cupLeaves } = this.options;
    const out = this.engine.start(this.seats.map((s) => s.name), cash, maxRounds, trade === 1, cupLeaves === 1);
    for (const s of this.seats) s.idle = false;
    this.update();
    this.publish(out);
  }

  private publish(out: Outcome) {
    this.state = out.state;
    this.held = false;
    const anim = total(out.events);
    this.arm(anim);
    this.broadcast({ t: 'game', events: out.events, state: out.state, wait: Math.max(0, this.due - Date.now()) });
  }

  /** Agenda a jogada automática de quem precisa agir. */
  private arm(anim = 0) {
    clearTimeout(this.timer);
    if (!this.state || this.state.phase.k === 'over') return;
    const seat = this.seats[this.state.actor];
    this.due = 0;
    const { k } = this.state.phase;
    const full = this.options.turnTime * 1000;
    const quick = this.held || this.state.trade || k === 'roll' || k === 'debt' ? full : CHOICE_MS;
    const wait = seat.bot ? BOT_MS : passing(this.state) ? PASS_MS : Math.min(full, quick, seat.idle || !seat.client ? IDLE_MS : Infinity);
    this.due = Date.now() + (anim + wait) / this.speed;
    this.timer = setTimeout(() => {
      if (!this.engine) return;
      // Quem lançou os dados e só esqueceu de encerrar não perde tempo na próxima.
      if (!seat.bot && k === 'roll') seat.idle = true;
      try {
        this.publish(this.engine.auto(!seat.bot));
      } catch (err) {
        console.error(`sala ${this.code}: jogada automática falhou`, err);
      }
    }, (anim + wait) / this.speed);
  }

  private sendGame(client: Client) {
    client.send({ t: 'game', events: [], state: this.state!, wait: Math.max(0, this.due - Date.now()) });
  }

  private info(you: number): RoomInfo {
    return {
      code: this.code,
      seats: this.seats.map((s) => ({ name: s.name, pawn: s.pawn, bot: s.bot, online: s.bot || s.client !== null, gone: s.gone === true })),
      you,
      host: this.host,
      watchers: [...this.watchers].map((w) => w.name),
      playing: this.playing,
      options: this.options,
    };
  }

  private update() {
    this.seats.forEach((s, i) => s.client?.send({ t: 'room', room: this.info(i) }));
    for (const w of this.watchers) w.send({ t: 'room', room: this.info(-1) });
    if (this.seats.some((s) => s.client) || this.watchers.size > 0) this.emptySince = Infinity;
    else if (this.emptySince === Infinity) this.emptySince = Date.now();
    this.changed();
  }

  private broadcast(msg: ServerMsg, except?: Client) {
    for (const s of this.seats) if (s.client !== except) s.client?.send(msg);
    for (const w of this.watchers) w.send(msg);
  }
}
