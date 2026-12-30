import { Peer, type DataConnection } from 'peerjs';
import { RuleError } from '../../shared/engine.ts';
import { cleanName, Room, type Client, type Save } from '../../shared/room.ts';
import type { ClientMsg, GameState, RoomSummary, ServerMsg } from '../../shared/types.ts';
import { token, type Session } from './session.ts';
import { tab } from './store.ts';

/**
 * Salas sem servidor próprio. O navegador de quem cria a sala roda a partida (o host) e os outros se
 * ligam direto a ele por WebRTC. Um serviço público (PeerJS) só apresenta um navegador ao outro.
 *
 * Cada pessoa tem um endereço próprio, sorteado. O host tem também a "porta", um endereço feito do
 * código da sala, que é por onde o link chega. Todos guardam a lista de quem está na sala, em ordem de
 * chegada: se o host some, o primeiro da lista retoma a partida do último estado e os outros o procuram.
 */
const DOOR = 'barerango-1-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const TICK = 1500;
/** Silêncio que indica que o outro lado caiu. */
const DEAD = 6500;
const DIAL = 6000;
const MAX_GUESTS = 24;

interface Member {
  /** Resumo do token: reconhece o dono do lugar sem revelar o token a ninguém. */
  key: string;
  peer: string;
}
interface Crew {
  /** Quantas vezes a sala já trocou de host. Entre dois hosts, vale o maior. */
  epoch: number;
  host: string;
  /** Por ordem de chegada. */
  line: Member[];
  save: Save;
}
type See = { t: 'see'; host: string | null; epoch: number; guests: number; room: RoomSummary | null };
type Up = ClientMsg | { t: 'who' } | { t: 'ping' } | { t: 'rival'; host: string; token: string } | { t: 'hi'; name: string; token: string; watch: boolean; pawn?: number };
type Down = ServerMsg | See | { t: 'crew'; crew: Crew } | { t: 'bye'; to?: string } | { t: 'ping' };

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const other = <T>(ms: number, value: T) => new Promise<T>((ok) => setTimeout(() => ok(value), ms));

async function digest(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Ligação já aberta. Guarda o que chega até alguém ouvir. */
class Link {
  heard = Date.now();
  budget = 30;
  onMessage: ((m: never) => void) | null = null;
  onClose: () => void = () => {};
  private early: unknown[] = [];
  private conn: DataConnection;

  constructor(conn: DataConnection) {
    this.conn = conn;
    conn.on('data', (raw) => {
      this.heard = Date.now();
      if (typeof raw !== 'string') return;
      let msg: unknown;
      try { msg = JSON.parse(raw); } catch { return; }
      if (typeof msg !== 'object' || msg === null) return;
      if (this.onMessage) this.onMessage(msg as never);
      else if (this.early.length < 50) this.early.push(msg);
    });
    conn.on('close', () => this.onClose());
    conn.on('error', () => this.close());
  }

  get peer() {
    return this.conn.peer;
  }
  get open() {
    return this.conn.open;
  }
  listen(f: (m: never) => void) {
    this.onMessage = f;
    for (const m of this.early.splice(0)) f(m as never);
  }
  send(m: Up | Down) {
    if (this.conn.open) void this.conn.send(JSON.stringify(m));
  }
  /** Fecha sem avisar `onClose`. */
  close() {
    const told = this.onClose;
    this.onClose = () => {};
    this.conn.close();
    return told;
  }
}

interface Guest {
  link: Link;
  key: string;
  client: Client;
}

export class Mesh implements Session {
  private module: WebAssembly.Module;
  private listen: (m: ServerMsg) => void;
  private status: (text: string | null) => void;

  private self: Promise<Peer> | null = null;
  private id = '';
  private key = '';
  private role: 'none' | 'seek' | 'guest' | 'host' = 'none';
  private code = '';
  private name = '';
  private watch = false;
  /** Muda a cada troca de papel, para que uma busca antiga perceba que ficou para trás. */
  private run = 0;
  private closed = false;

  private up: Link | null = null;
  private crew: Crew | null = null;
  private state: GameState | null = null;

  private room: Room | null = null;
  private local: Client | null = null;
  private epoch = 0;
  private line: Member[] = [];
  private guests = new Set<Guest>();
  private door: Peer | null = null;
  /** Todos que passaram pela sala sem se despedir: a quem perguntar se eu ficar isolado. */
  private known = new Set<string>();
  private keys = new Set<string>();
  private claimed = 0;
  private beats = 0;
  private checking = false;

  private peek: Link | null = null;
  private beat: ReturnType<typeof setInterval>;
  private last = Date.now();

  constructor(module: WebAssembly.Module, listen: (m: ServerMsg) => void, status: (text: string | null) => void) {
    this.module = module;
    this.listen = listen;
    this.status = status;
    this.beat = setInterval(() => this.tick(), TICK);
    addEventListener('pagehide', this.bye);
  }

  // ---- o que a tela pede ----

  send(msg: ClientMsg) {
    switch (msg.t) {
      case 'list':
        if (msg.code) void this.look(msg.code);
        break;
      case 'create':
        void this.create(msg.name);
        break;
      case 'join':
        void this.join(msg.code.trim().toUpperCase(), msg.name, msg.watch === true, msg.pawn);
        break;
      case 'leave':
        this.quit();
        this.listen({ t: 'left' });
        break;
      default:
        if (this.role === 'host') this.play(this.local!, msg);
        else if (this.role === 'guest') this.up?.send(msg);
    }
  }

  close() {
    this.quit();
    this.closed = true;
    clearInterval(this.beat);
    removeEventListener('pagehide', this.bye);
    this.peek?.close();
    // Dá tempo de a despedida sair.
    setTimeout(() => void this.self?.then((p) => p.destroy()).catch(() => {}), 500);
  }

  /** Sai de vez: o computador fica com o lugar. */
  private quit() {
    this.run++;
    if (this.role === 'host') {
      this.room!.leave(this.local!, true);
      this.stopHosting(true);
    }
    const up = this.up;
    this.up = null;
    if (up) {
      up.onClose = () => {};
      up.send({ t: 'leave' });
      setTimeout(() => up.close(), 300);
    }
    this.role = 'none';
    this.crew = this.state = null;
    tab.remove('mesa');
    this.status(null);
  }

  /** Aba fechada ou recarregada: passa a sala adiante, mas o lugar continua reservado. */
  private bye = () => {
    if (this.role !== 'host') return;
    for (const g of this.guests) g.link.send({ t: 'bye' });
  };

  // ---- endereços e ligações ----

  private ready(): Promise<Peer> {
    this.self ??= new Promise<Peer>((ok, fail) => {
      const id = crypto.randomUUID();
      const peer = new Peer(id, { debug: 0, config: ICE });
      peer.on('open', () => {
        this.id = id;
        ok(peer);
      });
      peer.on('connection', (c) => this.answer(c));
      this.keep(peer);
      const give = setTimeout(() => {
        if (peer.open) return;
        this.self = null;
        peer.destroy();
        fail(new Error('sem acesso'));
      }, 12_000);
      peer.on('open', () => clearTimeout(give));
    });
    return this.self;
  }

  /** Mantém o endereço no serviço. As ligações já abertas não dependem disso. */
  private keep(peer: Peer) {
    peer.on('error', () => {});
    peer.on('disconnected', () => setTimeout(() => {
      if (!peer.destroyed && peer.disconnected) peer.reconnect();
    }, 3000));
  }

  private async dial(id: string): Promise<Link | null> {
    const peer = await this.ready().catch(() => null);
    if (!peer || peer.destroyed || peer.disconnected || id === this.id) return null;
    const conn = peer.connect(id, { reliable: true });
    if (!conn) return null;
    const link = new Link(conn);
    const ok = await new Promise<boolean>((done) => {
      const missing = (e: Error & { type: string }) => {
        if (e.type === 'peer-unavailable' && e.message.includes(id)) finish(false);
      };
      const finish = (v: boolean) => {
        peer.off('error', missing);
        clearTimeout(timer);
        done(v);
      };
      const timer = setTimeout(() => finish(false), DIAL);
      peer.on('error', missing);
      conn.on('open', () => finish(true));
      conn.on('close', () => finish(false));
    });
    if (!ok) {
      link.close();
      return null;
    }
    return link;
  }

  /** Pergunta a um endereço quem é o host. */
  private async ask(id: string): Promise<{ link: Link; see: See } | null> {
    const link = await this.dial(id);
    if (!link) return null;
    const see = await Promise.race([
      new Promise<See>((ok) => {
        link.listen((m: Down) => m.t === 'see' && ok(m));
        link.send({ t: 'who' });
      }),
      other(3000, null),
    ]);
    if (see) return { link, see };
    link.close();
    return null;
  }

  /** Procura o host entre os endereços dados, seguindo a indicação de quem já o achou. */
  private async find(ids: string[], epoch = 0): Promise<{ link: Link | null; see: See | null; alive: Map<string, See> }> {
    const alive = new Map<string, See>();
    const asked = new Set<string>([this.id]);
    let best: { link: Link; see: See } | null = null;
    let next = ids;
    for (let hop = 0; hop < 3 && next.length; hop++) {
      const batch = [...new Set(next)].filter((i) => !asked.has(i));
      next = [];
      await new Promise<void>((done) => {
        let left = batch.length;
        if (!left) done();
        for (const id of batch) {
          asked.add(id);
          void this.ask(id).then((r) => {
            if (r) {
              const { see, link } = r;
              alive.set(id, see);
              const hosting = see.room !== null && see.epoch >= epoch && see.host !== this.id;
              if (hosting && (!best || see.epoch > best.see.epoch)) {
                best?.link.close();
                best = r;
                // Achou: não espera pelos endereços que não respondem.
                done();
              } else {
                if (see.room === null && see.host && see.epoch >= epoch) next.push(see.host);
                link.close();
              }
            }
            if (--left === 0) done();
          });
        }
      });
      if (best) break;
    }
    const hit = best as { link: Link; see: See } | null;
    return { link: hit?.link ?? null, see: hit?.see ?? null, alive };
  }

  /** Espia a sala do convite: quem está nela e quais peões restam. */
  private async look(code: string) {
    if (this.role !== 'none' || this.checking) return;
    this.checking = true;
    try {
      if (!this.peek?.open) {
        this.peek?.close();
        this.peek = null;
        const { link, see } = await this.find([DOOR + code]);
        if (this.role !== 'none' || this.closed) return void link?.close();
        this.peek = link;
        link?.listen((m: Down) => m.t === 'see' && this.role === 'none' && this.listen({ t: 'rooms', rooms: m.room ? [m.room] : [] }));
        if (link) link.onClose = () => (this.peek = null);
        this.listen({ t: 'rooms', rooms: see?.room ? [see.room] : [] });
      } else this.peek.send({ t: 'who' });
    } finally {
      this.checking = false;
    }
  }

  // ---- entrar ----

  private async create(name: string) {
    if (this.role !== 'none') return;
    const run = ++this.run;
    this.role = 'seek';
    this.status('Abrindo a sala…');
    this.name = cleanName(name);
    this.watch = false;
    try {
      this.key = await digest(token.get());
      await this.ready();
      for (let k = 0; k < 6; k++) {
        this.code = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => LETTERS[n % LETTERS.length]).join('');
        if (await this.claim()) break;
      }
      if (!this.door) throw new Error('sem código');
      if (run !== this.run) return this.shutDoor();
      this.epoch = 1;
      this.host(new Room(this.code, this.module), null);
    } catch {
      if (run !== this.run) return;
      this.role = 'none';
      this.status(null);
      this.listen({ t: 'error', text: 'Não deu para abrir a sala. Confira a internet e tente de novo.' });
    }
  }

  private async join(code: string, name: string, watch: boolean, pawn?: number) {
    if (this.role !== 'none') return;
    const run = ++this.run;
    this.role = 'seek';
    this.code = code;
    this.name = cleanName(name);
    this.watch = watch;
    this.status('Entrando na sala…');
    this.key = await digest(token.get());
    // Página recarregada no meio da sala: ainda sabe quem estava nela.
    const saved = JSON.parse(tab.get('mesa') ?? 'null') as { code: string; crew: Crew; state: GameState | null; hosting: boolean } | null;
    const mine = saved?.code === code ? saved : null;
    const fast = this.peek?.open ? this.peek : null;
    this.peek = null;
    if (fast) fast.onClose = () => {};
    if (fast && (await this.enter(fast, run, pawn))) return;
    const until = Date.now() + (mine ? 16_000 : 9000);
    const reach = await this.ready().then(() => true, () => false);
    let alone = 0;
    while (run === this.run && reach) {
      const { link, alive } = await this.find([...(mine?.crew.line.map((m) => m.peer) ?? []), DOOR + code], mine?.crew.epoch);
      if (run !== this.run) return void link?.close();
      if (link && (await this.enter(link, run, pawn))) return;
      if (run !== this.run) return;
      // Era o host e não sobrou ninguém: retoma do que guardou.
      if (mine?.hosting && !alive.size && ++alone >= 2) {
        this.crew = mine.crew;
        this.state = mine.state;
        return this.takeOver(null);
      }
      if (Date.now() > until) break;
      await wait(1200);
    }
    if (run !== this.run) return;
    this.role = 'none';
    this.status(null);
    this.listen({ t: 'left', reason: reach ? 'Sala não encontrada. Confira o código, ou veja se o host ainda está com a página aberta.' : 'Sem acesso ao serviço que liga os jogadores. Confira a internet.' });
  }

  /** Apresenta-se ao host e, se aceito, passa a ouvi-lo. */
  private async enter(link: Link, run: number, pawn?: number): Promise<boolean> {
    const ok = await Promise.race([
      new Promise<boolean>((done) => {
        link.onClose = () => done(false);
        link.listen((m: Down) => {
          if (m.t === 'see' || m.t === 'ping') return;
          if (this.up !== link) {
            if (m.t === 'bye') return done(false);
            if (run !== this.run) return;
            if (m.t === 'error') this.listen(m);
            if (m.t === 'error' || m.t === 'left') return done(false);
            this.up = link;
            this.role = 'guest';
            this.status(null);
            done(true);
          }
          this.hear(link, m);
        });
        link.send({ t: 'hi', name: this.name, token: token.get(), watch: this.watch, pawn });
      }),
      other(DIAL, false),
    ]);
    if (!ok || run !== this.run) {
      if (this.up === link) this.up = null;
      link.close();
      return false;
    }
    link.onClose = () => void this.lost(false);
    return true;
  }

  // ---- convidado ----

  private hear(link: Link, m: Down) {
    if (link !== this.up) return;
    switch (m.t) {
      case 'ping':
      case 'see':
        return;
      case 'bye':
        return void this.lost(true, m.to);
      case 'crew':
        this.crew = m.crew;
        return this.remember();
      case 'room':
        this.watch = m.room.you < 0;
        break;
      case 'game':
        this.state = m.state;
        this.remember();
        break;
      case 'left':
        // Removido, ou a partida foi aberta em outra aba.
        this.run++;
        this.up = null;
        link.close();
        this.role = 'none';
        this.crew = this.state = null;
        tab.remove('mesa');
        break;
    }
    // Sala de volta à espera: o estado da partida anterior não vale mais.
    if (m.t === 'room' && !m.room.playing) this.state = null;
    this.listen(m);
  }

  private remember() {
    if (this.crew) tab.set('mesa', JSON.stringify({ code: this.code, crew: this.crew, state: this.state, hosting: this.role === 'host' }));
  }

  /**
   * O host sumiu. `bye`: avisou que ia; do contrário pode ser só a minha ligação com ele.
   * `heir`: já há outro host e é ele que devo procurar.
   */
  private async lost(bye: boolean, heir?: string) {
    if (this.role !== 'guest' || !this.crew) return;
    const run = ++this.run;
    this.up?.close();
    this.up = null;
    this.role = 'seek';
    const { host, line, epoch } = this.crew;
    const rest = line.filter((m) => m.peer !== host);
    const place = rest.findIndex((m) => m.peer === this.id);
    const ahead = rest.slice(0, Math.max(0, place)).map((m) => m.peer);
    if (heir && heir !== this.id && !ahead.includes(heir)) ahead.unshift(heir);
    this.status(bye ? 'O host saiu. Passando a sala adiante…' : 'Conexão perdida. Procurando a sala…');
    const until = Date.now() + 45_000;
    // Uma falha só pode ser acaso da rede: quem está à frente tem duas chances de responder.
    const misses = new Map<string, number>();
    while (run === this.run) {
      if (bye && !ahead.length) return this.takeOver(host);
      const { link, alive } = await this.find([...ahead, ...(bye ? [] : [host]), DOOR + this.code], bye && !heir ? epoch + 1 : epoch);
      if (run !== this.run) return void link?.close();
      if (link && (await this.enter(link, run))) return;
      if (run !== this.run) return;
      // Ninguém à frente responde, e o host sumiu ou já largou a sala: é a minha vez de assumir.
      const left = !alive.has(host) || alive.get(host)!.room === null;
      for (const p of ahead) misses.set(p, alive.has(p) ? 0 : (misses.get(p) ?? 0) + 1);
      if (left && ahead.every((p) => misses.get(p)! >= 2)) return this.takeOver(host);
      if (Date.now() > until) return this.takeOver(host);
      await wait(1000);
    }
  }

  // ---- host ----

  /** Assume a sala a partir do último retrato que recebeu. */
  private takeOver(gone: string | null) {
    const { save, line, epoch } = this.crew!;
    const old = line.find((m) => m.peer === gone)?.key;
    this.epoch = epoch + 1;
    const room = new Room(this.code, this.module);
    // Na espera, o lugar de quem saiu fica livre; na partida, continua reservado para ele voltar.
    const seats = this.state ? save.seats : save.seats.filter((s) => s.bot || s.token !== old);
    try {
      room.load({ ...save, seats }, this.state, this.key);
    } catch (err) {
      console.error('não deu para retomar a partida', err);
      this.quit();
      this.listen({ t: 'left', reason: 'Não deu para retomar a partida.' });
      return;
    }
    this.host(room, line.filter((m) => m.peer !== gone && m.key !== this.key));
    void this.reclaim();
    setTimeout(() => {
      if (this.room !== room) return;
      const here = new Set([...this.guests].map((g) => g.link.peer));
      this.line = this.line.filter((m) => m.peer === this.id || here.has(m.peer));
      room.prune();
      this.spread();
    }, 15_000);
  }

  private host(room: Room, line: Member[] | null) {
    this.run++;
    this.room = room;
    this.role = 'host';
    this.guests.clear();
    this.line = [{ key: this.key, peer: this.id }, ...(line ?? [])];
    this.last = Date.now();
    this.known = new Set(this.line.map((m) => m.peer));
    this.keys = new Set([...this.line.map((m) => m.key), ...room.save().seats.map((s) => s.token)]);
    this.status(null);
    room.changed = () => this.spread();
    const client: Client = {
      name: this.name,
      token: this.key,
      // Cópia por JSON, como na rede, para que a interface nunca divida objetos com a sala.
      send: (m) => {
        const copy = JSON.parse(JSON.stringify(m)) as ServerMsg;
        queueMicrotask(() => {
          if (this.local !== client) return;
          if (copy.t === 'game') this.state = copy.state;
          if (copy.t === 'room') this.watch = copy.room.you < 0;
          if (copy.t === 'room' && !copy.room.playing) this.state = null;
          if (copy.t !== 'shake') this.remember();
          this.listen(copy);
        });
      },
    };
    this.local = client;
    room.join(client, this.watch);
  }

  /** Conta a todos quem está na sala, para que qualquer um possa assumir. */
  private spread() {
    if (this.role !== 'host') return;
    for (const m of this.line) {
      this.known.add(m.peer);
      this.keys.add(m.key);
    }
    // Quem joga vem antes da plateia na fila para assumir.
    const save = this.room!.save();
    const seated = new Set(save.seats.map((s) => s.token));
    const [me, ...rest] = this.line;
    this.line = [me, ...rest.filter((m) => seated.has(m.key)), ...rest.filter((m) => !seated.has(m.key))];
    this.crew = { epoch: this.epoch, host: this.id, line: this.line, save };
    for (const g of this.guests) g.link.send({ t: 'crew', crew: this.crew });
    this.remember();
  }

  private stopHosting(bye: boolean, to?: string) {
    const room = this.room!;
    room.changed = () => {};
    room.close();
    this.room = this.local = null;
    for (const g of this.guests) {
      if (bye) g.link.send({ t: 'bye', to });
      const { link } = g;
      link.onClose = () => {};
      setTimeout(() => link.close(), 300);
    }
    this.guests.clear();
    this.shutDoor();
  }

  private shutDoor() {
    this.door?.destroy();
    this.door = null;
  }

  /** Tenta ficar com o endereço do código. Logo após uma troca ele ainda pode estar com o host antigo. */
  private claim(): Promise<boolean> {
    this.shutDoor();
    const door = new Peer(DOOR + this.code, { debug: 0, config: ICE });
    this.door = door;
    door.on('connection', (c) => this.answer(c));
    this.keep(door);
    return new Promise((ok) => {
      const drop = () => {
        if (this.door === door) this.door = null;
        door.destroy();
        ok(false);
      };
      const timer = setTimeout(() => !door.open && drop(), 8000);
      door.on('open', () => {
        clearTimeout(timer);
        ok(true);
      });
      door.on('error', (e) => e.type === 'unavailable-id' && drop());
    });
  }

  /** Retoma o endereço do código. Se outro host está com ele, os dois se comparam e um cede (`recheck`). */
  private async reclaim() {
    this.claimed = Date.now();
    const { run } = this;
    if ((await this.claim()) || run !== this.run) return;
    const r = await this.ask(DOOR + this.code);
    if (!r) return;
    const { link, see } = r;
    if (run === this.run && see.room && see.host && see.host !== this.id) {
      link.send({ t: 'rival', host: this.id, token: token.get() });
      this.known.add(see.host);
      void this.recheck();
    }
    setTimeout(() => link.close(), 1000);
  }

  /** Quem me procura: respondo onde está o host; se sou eu, deixo entrar. */
  private answer(conn: DataConnection) {
    const link = new Link(conn);
    if (this.guests.size >= MAX_GUESTS) return void conn.on('open', () => link.close());
    let guest: Guest | null = null;
    let entering = false;
    // Curiosos que não entram nem perguntam mais nada são desligados.
    const idle = setInterval(() => !guest && Date.now() - link.heard > 30_000 && (clearInterval(idle), link.close()), 10_000);
    const drop = (quit: boolean) => {
      if (!guest) return;
      const g = guest;
      guest = null;
      if (!this.guests.delete(g) || !this.room) return;
      this.line = this.line.filter((m) => m.peer !== g.link.peer);
      if (quit) this.known.delete(g.link.peer);
      this.room.leave(g.client, quit);
      this.spread();
    };
    link.onClose = () => {
      clearInterval(idle);
      drop(false);
    };
    link.listen((m: Up) => {
      if (m.t === 'ping' || --link.budget < 0) return;
      if (m.t === 'who') {
        const host = this.role === 'host';
        return link.send({ t: 'see', host: host ? this.id : this.role === 'guest' ? this.crew?.host ?? null : null, epoch: host ? this.epoch : this.crew?.epoch ?? 0, guests: this.guests.size, room: host ? this.room!.summary() : null });
      }
      if (this.role !== 'host' || !this.room) return void (m.t === 'hi' && link.send({ t: 'bye' }));
      if (m.t === 'rival') {
        // Só vale de quem já esteve na sala; `recheck` confere o resto.
        void digest(String(m.token ?? '').slice(0, 64)).then((key) => {
          if (!this.keys.has(key)) return;
          this.known.add(String(m.host));
          void this.recheck();
        });
        return;
      }
      if (m.t === 'hi') {
        if (guest || entering) return;
        const secret = String(m.token ?? '').slice(0, 64);
        if (secret.length < 16) return link.send({ t: 'error', text: 'Identificação inválida. Recarregue a página.' });
        entering = true;
        void digest(secret).then((key) => {
          entering = false;
          const room = this.room;
          if (!room || !link.open) return;
          const client: Client = {
            name: cleanName(m.name),
            token: key,
            send: (msg) => {
              link.send(msg);
              if (msg.t === 'left' && guest) {
                this.guests.delete(guest);
                this.line = this.line.filter((x) => x.peer !== link.peer);
                guest = null;
              }
            },
          };
          // Volta de quem caiu mantém a vez na fila se a troca de host ainda não a tirou de lá.
          const spot = this.line.findIndex((x) => x.key === key);
          const me = { key, peer: link.peer };
          if (spot > 0) this.line[spot] = me;
          else this.line.push(me);
          guest = { link, key, client };
          this.guests.add(guest);
          const refused = room.join(client, m.watch === true, m.pawn);
          if (refused) {
            link.send({ t: 'error', text: refused });
            this.guests.delete(guest);
            this.line = this.line.filter((x) => x !== me);
            guest = null;
            return;
          }
          this.spread();
        });
        return;
      }
      if (!guest) return;
      if (m.t === 'leave') {
        const g = guest;
        drop(true);
        return void g.link.close();
      }
      this.play(guest.client, m);
    });
  }

  private play(client: Client, msg: ClientMsg) {
    try {
      this.room!.handle(client, msg);
    } catch (err) {
      if (!(err instanceof RuleError)) console.error('erro ao tratar mensagem', err);
      client.send({ t: 'error', text: err instanceof RuleError ? err.message : 'Algo deu errado.' });
    }
  }

  // ---- vigia ----

  private tick() {
    const now = Date.now();
    // Celular bloqueado ou máquina suspensa: enquanto dormia, os outros podem ter seguido sem mim.
    const slept = now - this.last > DEAD;
    this.last = now;
    if (this.role === 'guest' && this.up) {
      if (slept) this.up.heard = now;
      if (now - this.up.heard > DEAD) return void this.lost(false);
      this.up.send({ t: 'ping' });
    }
    if (this.role !== 'host') return;
    for (const g of [...this.guests]) {
      if (slept) g.link.heard = now;
      g.link.budget = Math.min(30, g.link.budget + 20);
      if (now - g.link.heard > DEAD) g.link.close()();
      else g.link.send({ t: 'ping' });
    }
    if (!this.door && now - this.claimed > 2500) void this.reclaim();
    // Sozinho numa sala que tinha mais gente: talvez quem ficou isolado seja eu.
    if (slept || (!this.guests.size && ++this.beats % 3 === 0)) void this.recheck();
  }

  /** Dois hosts para a mesma sala: fica quem tem mais trocas; no empate, quem tem mais gente. */
  private async recheck() {
    const known = [...this.known].filter((p) => p !== this.id).slice(-12);
    if (this.checking || !known.length) return;
    this.checking = true;
    const run = this.run;
    try {
      const { link, see } = await this.find(this.door?.open ? known : [...known, DOOR + this.code], this.epoch);
      if (!link || !see) return;
      const yields = see.epoch > this.epoch || (see.epoch === this.epoch && (see.guests > this.guests.size || (see.guests === this.guests.size && String(see.host) < this.id)));
      if (run !== this.run || this.role !== 'host' || !yields) return void link.close();
      this.stopHosting(true, see.host ?? undefined);
      this.role = 'seek';
      const now = ++this.run;
      this.status('Voltando para a sala…');
      if (await this.enter(link, now)) return;
      if (now === this.run) {
        this.role = 'none';
        void this.join(this.code, this.name, this.watch);
      }
    } finally {
      this.checking = false;
    }
  }
}
