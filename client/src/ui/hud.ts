import type { ClientMsg, GameEvent, GameState, RoomInfo, Tile, Trade } from '../../../shared/types.ts';
import { MAX_SEATS } from '../../../shared/types.ts';
import { CARD_MS, MONOPOLY_MS, passing } from '../../../shared/pace.ts';
import { type Channel, isMuted, setMuted, setVolume, sfx, volume } from '../sound.ts';
import { store } from '../store.ts';
import { FEES, GROUP, LUCK, MALL, money, PLAYER, PLAYER_TEXT } from '../theme.ts';
import { facing, Heap } from '../world/heap.ts';
import type { World } from '../world/world.ts';
import { art, type Art } from './art.ts';
import { bill, change, faces, stash } from './bills.ts';
import { dialog, h, icon, iconButton, list, toast } from './dom.ts';
import { showRules } from './rules.ts';
import { portrait } from './thumbs.ts';

type Panel = { k: 'tile'; tile: number } | { k: 'folio'; p: number } | { k: 'trade'; draft: Trade } | null;

const houses = (n: number) => `${n} ${n > 1 ? 'casas' : 'casa'}`;
const BUILT: Art[] = ['lot', 'h1', 'h2', 'h3', 'hotel'];
const WHY = {
  malls: 'Comprou os quatro shoppings.',
  side: 'Dominou um lado inteiro do tabuleiro.',
  groups: 'Completou três grupos de cor.',
  last: 'Foi quem sobrou.',
  rounds: 'Tinha o maior patrimônio no fim das rodadas.',
};
const color = (t: Tile) => (t.group < 0 ? MALL : GROUP[t.group]);

/** Tamanho do cartão antes de deitar na placa, em pixels; e a largura da placa na mesa. */
const PLATE = [204, 100];
const PLANK = 2.8;

/** Transformação que leva um retângulo aos quatro cantos dados, em sentido horário a partir do alto à esquerda. */
function warp(w: number, h: number, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: number[][]) {
  const [ax, ay, bx, by] = [x1 - x2, y1 - y2, x3 - x2, y3 - y2];
  const [sx, sy] = [x0 - x1 + x2 - x3, y0 - y1 + y2 - y3];
  const det = ax * by - bx * ay;
  const g = (sx * by - bx * sy) / det;
  const k = (ax * sy - sx * ay) / det;
  const m = [(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + k * x3) / h, (y3 - y0 + k * y3) / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1];
  return `matrix3d(${m.map((v) => v.toFixed(8)).join()})`;
}


const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Uma opção do cartão de ação. */
interface Option {
  art: Node;
  label: string;
  note?: string;
  price?: number;
  main?: boolean;
  /** Motivo para estar bloqueada. */
  off?: string | false;
  go: () => void;
}

/** Disputa de um imóvel nos dados, como está no placar. */
interface Match {
  /** Quem quer o imóvel e o dono. */
  who: [number, number];
  tile: number;
  sums: [number | null, number | null];
  wins: [number, number];
  text: string;
}

interface Card {
  el: HTMLElement;
  cash: HTMLElement;
  tag: HTMLElement;
  note: HTMLElement;
  /** O dinheiro de cada um em cédulas. */
  time: HTMLElement;
}

export class Hud {
  readonly el: HTMLElement;
  private room: RoomInfo;
  private state: GameState | null = null;
  private busy = false;
  private due = 0;
  private span = 1;
  private panel: Panel = null;
  private money: number[] = [];
  /** Último lance de cada um, mostrado no cartão dele. */
  private acts: string[] = [];
  private cards: Card[] = [];
  /** Montinho de cédulas de cada um. */
  private heaps: Heap[] = [];
  private wads = h('div', { class: 'wads', 'aria-hidden': 'true' });
  private overShown = false;
  private why: keyof typeof WHY | null = null;
  /** Onde terminam os cartões em tela pequena, em pixels. */
  private under = 0;
  /** Rodapé do resultado: o que fazer depois da partida. */
  private next: HTMLElement | null = null;
  /** Imóveis marcados para vender ao banco. */
  private selling: number[] = [];
  /** Casa escolhida para a Copa ou para a viagem. */
  private choice: number | null = null;
  /** Escolhendo o destino da viagem direto no tabuleiro. */
  private picking = false;
  /** Já pediu o tempo cheio para a decisão atual. */
  private held = false;
  /** Nível marcado no cartão de compra ou de obra. */
  private plan: number | null = null;
  /** Lança os dados sozinho na minha vez. */
  private hands = store.get('auto') === '1';
  /** Quem está na vez tirou dupla e joga de novo. */
  private doubled = false;
  /** Decisão que está no cartão, para a entrada só animar uma vez. */
  private shown = '';
  private match: Match | null = null;
  private auto: ReturnType<typeof setTimeout> | undefined;
  private clock: ReturnType<typeof setInterval>;

  private people = h('section', { class: 'people', 'aria-label': 'Jogadores' });
  private round = h('p', { class: 'round' });
  /** De quem é a vez, no alto da tela, e a chave de dados automáticos. */
  private whose = h('p', { class: 'turn', role: 'status' });
  private hand = h('div', { class: 'hand' });
  private side = h('section', { class: 'side' });
  private log = h('ol', { class: 'log', 'aria-live': 'polite' });
  private feed: HTMLElement;
  private bar = h('section', { class: 'bar', 'aria-label': 'Sua jogada' });
  private play = h('section', { class: 'play', 'aria-label': 'Escolha sua ação', 'aria-live': 'polite', hidden: true });
  private tip = h('p', { class: 'tip', hidden: true });
  private notice = h('div', { class: 'notice', hidden: true });
  private memo = h('div', { class: 'memo', hidden: true });
  private board = h('section', { class: 'duel', 'aria-label': 'Disputa nos dados', 'aria-live': 'polite', hidden: true });
  private audience = h('p', { class: 'audience', hidden: true });
  /** Nome e valor do imóvel sob o mouse. */
  private hint = h('div', { class: 'hint', hidden: true });
  /** Cédulas voando de um jogador para o outro. */
  private bills = h('div', { class: 'bills', 'aria-hidden': 'true' });
  /** Preços de venda sobre as casas do tabuleiro. */
  private prices = h('div', { class: 'prices' });
  private mixer: HTMLElement;
  private sound: HTMLButtonElement;

  private tiles: Tile[];
  private world: World;
  private send: (m: ClientMsg) => void;

  constructor(room: RoomInfo, tiles: Tile[], world: World, send: (m: ClientMsg) => void) {
    this.room = room;
    this.tiles = tiles;
    this.world = world;
    this.send = send;

    this.feed = h('section', { class: 'sheet deed feed', 'aria-label': 'Histórico', hidden: true },
      h('header', null, h('h2', null, 'Histórico'), iconButton('close', 'Fechar histórico', () => (this.feed.hidden = true))), this.log);

    this.sound = iconButton(isMuted() ? 'mute' : 'sound', 'Som e música', () => this.showMixer(!!this.mixer.hidden));
    this.sound.setAttribute('aria-expanded', 'false');
    this.mixer = this.buildMixer();
    const tools = h('nav', { class: 'tools', 'aria-label': 'Ferramentas' },
      this.round,
      this.whose,
      this.hand,
      this.sound,
      iconButton('history', 'Histórico', () => {
        const show = this.feed.hidden;
        this.open(null);
        this.feed.hidden = !show;
        this.log.scrollTop = this.log.scrollHeight;
      }),
      iconButton('help', 'Como jogar', showRules),
      iconButton('exit', 'Sair da partida', () => this.leave()),
    );

    this.el = h('div', { class: 'hud' }, this.prices, this.people, this.wads, this.world.cover, h('div', { class: 'top' }, h('div', { class: 'desk' }, tools, this.mixer, this.audience), this.board), h('div', { class: 'right' }, this.side, this.feed), this.tip, this.bar, this.play, this.notice, this.memo, this.hint, this.bills);
    this.drawAudience();
    addEventListener('keydown', this.key);
    addEventListener('pointerdown', this.away);
    this.el.addEventListener('pointerdown', this.stay);
    this.clock = setInterval(() => this.tickClock(), 200);
    this.world.onPick = (tile) => this.pick(tile);
    this.world.onHover = (tile, x, y) => this.point(tile, x, y);
    this.world.onHold = (on) => {
      clearTimeout(this.auto);
      // Com o copo na mão, os botões de lançar só atrapalham.
      this.el.classList.toggle('holding', on);
      this.tip.textContent = on ? 'Solte para jogar os dados' : 'Segure o copo e chacoalhe';
    };
    this.world.onThrow = () => {
      this.tip.hidden = true;
      this.act({ a: 'roll' });
    };
    this.world.onFest = (p) => this.party(p);
    this.world.onShake = (path) => this.send({ t: 'shake', path });
    this.world.look('mesa');
    this.world.pawns = room.seats.map((s) => s.pawn);
    this.measure();
    addEventListener('resize', this.measure);
  }

  destroy() {
    clearInterval(this.clock);
    clearTimeout(this.auto);
    removeEventListener('keydown', this.key);
    removeEventListener('pointerdown', this.away);
    removeEventListener('resize', this.measure);
    this.world.onPick = this.world.onHold = this.world.onThrow = this.world.onShake = this.world.onHover = this.world.onFest = () => {};
    this.world.setPlates([]);
    this.world.arm(false);
    this.world.setInset({ left: 0, right: 0, top: 0, bottom: 0 });
    document.querySelectorAll('dialog').forEach((d) => d.close());
    this.el.remove();
  }

  /** Letreiro da festa no estádio, para todos verem quem chegou à Copa. */
  private party(p: number | null) {
    this.el.classList.toggle('night', p !== null);
    this.el.querySelector('.goal')?.remove();
    if (p === null) return;
    this.el.append(h('div', { class: 'goal', role: 'status', style: `--c:${PLAYER[p]}` },
      h('b', { 'aria-label': 'Gol!' }, [...'GOOOL!'].map((x, k) => h('span', { 'aria-hidden': 'true', style: `--k:${k}` }, x))),
      h('p', null, this.chip(p), h('span', null, h('strong', null, this.name(p)), ' chegou à Copa do Mundo'))));
  }

  // ---- som ----

  private buildMixer() {
    const slider = (label: string, k: Channel) => {
      const out = h('output', null, `${Math.round(volume(k) * 100)}%`);
      return h('label', null, h('span', null, label, out), h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(volume(k) * 100),
        oninput: (e: Event) => {
          const v = Number((e.target as HTMLInputElement).value);
          out.textContent = `${v}%`;
          setVolume(k, v / 100);
          // Mexer no volume é pedir para ouvir.
          if (isMuted() && v) mute(false);
        },
        onchange: () => k === 'efeitos' && sfx.gain() }));
    };
    const flag = h('input', { type: 'checkbox', role: 'switch', checked: !isMuted(), onchange: () => mute(!flag.checked) });
    const mute = (on: boolean) => {
      setMuted(on);
      flag.checked = !on;
      this.sound.replaceChildren(icon(on ? 'mute' : 'sound'));
    };
    return h('section', { class: 'sheet mixer', 'aria-label': 'Volume', hidden: true },
      slider('Música', 'musica'), slider('Efeitos e abertura', 'efeitos'), h('label', { class: 'switch' }, flag, 'Som ligado'));
  }

  private showMixer(on: boolean) {
    this.mixer.hidden = !on;
    this.sound.setAttribute('aria-expanded', String(on));
  }

  private away = (e: Event) => {
    if (!this.mixer.hidden && !(e.target as Element).closest?.('.desk')) this.showMixer(false);
  };

  /** Quem está assistindo, para todo mundo ver. */
  private drawAudience() {
    const names = this.room.watchers;
    const was = this.audience.hidden;
    this.audience.hidden = !names.length;
    this.audience.replaceChildren(icon('eye'), h('span', null, h('small', null, 'Assistindo'), ' ', h('b', null, list(names, 2))));
    this.audience.title = list(names);
    // Em tela pequena, a linha da plateia empurra o tabuleiro para baixo.
    if (was !== this.audience.hidden) this.measure();
  }

  private measure = () => {
    this.seat();
    this.placeTip();
    this.drawPrices();
  };

  /** Enquadra a mesa e põe o cartão de cada um nos lados de baixo do tabuleiro: placas de madeira na mesa ou, em tela pequena, cartões. */
  private seat() {
    const n = this.cards.length;
    // Metade em cada lado de baixo do tabuleiro, da esquerda para a direita.
    const half = Math.ceil(n / 2);
    const wide = innerWidth >= 900;
    const crowd = this.room.watchers.length > 0;
    this.hint.hidden = true;
    this.under = 0;
    if (wide) {
      const lay = () => this.world.setPlates(this.cards.map((_, p) => {
        const left = p < half;
        const [k, of] = left ? [p, half] : [p - half, n - half];
        return { edge: left ? 'bl' : 'br', shift: (k - (of - 1) / 2) * (PLANK + 0.12), w: PLANK, h: (PLANK * PLATE[1]) / PLATE[0] };
      }));
      // O tabuleiro e as placas ocupam tudo entre as ferramentas e o pé da tela; a barra fica no canto vazio.
      this.world.fit([14, crowd && innerWidth < 1240 ? 96 : 64, innerWidth - 14, innerHeight - 12], () => {
        const [a, b, c, d] = this.world.bounds();
        const cup = this.world.cupAt();
        const all = lay().flat();
        return [Math.min(a, ...all.map((q) => q[0])), b, Math.max(c, cup.x + cup.r * 0.6, ...all.map((q) => q[0])), Math.max(d, cup.y + cup.r, ...all.map((q) => q[1]))];
      });
      const spots = lay();
      // As decisões aparecem no miolo do tabuleiro, sem cobrir as casas.
      const mid = this.world.heart();
      for (const [k, v] of Object.entries({ '--cx': mid.x, '--cy': mid.y, '--cw': mid.w })) this.el.style.setProperty(k, `${Math.round(v)}px`);
      // Com folga para a moldura e o halo de quem está na vez.
      this.world.shields = spots.map((quad) => {
        const [mx, my] = [0, 1].map((i) => quad.reduce((v, q) => v + q[i], 0) / 4);
        return quad.map(([x, y]) => [mx + (x - mx) * 1.12, my + (y - my) * 1.12]);
      });
      this.cards.forEach(({ el }, p) => {
        el.classList.add('plate');
        el.classList.remove('r');
        el.style.top = '';
        el.style.transform = warp(PLATE[0], PLATE[1], spots[p]);
        this.heaps[p]?.place(this.world.onPlate(p, 25 / PLATE[0], 80 / PLATE[0], 29 / PLATE[0]));
      });
      return;
    }
    // Em tela pequena, os cartões ladeiam o copo, no vão embaixo do tabuleiro.
    this.world.setPlates([]);
    const [w, tall] = [146, 74];
    const start = 58 + (crowd ? 30 : 0);
    const frame = (bottom: number) => {
      this.world.setInset({ left: 0, right: 0, top: start, bottom });
      return this.world.diamond();
    };
    const first = frame(Math.min(300, innerHeight * 0.36));
    // Encosta o tabuleiro nas ferramentas: sobra mais espaço embaixo para os cartões e as decisões.
    const d = frame(Math.max(Math.min(300, innerHeight * 0.36), innerHeight - start - first.up - first.down - 24));
    // Quanto a borda do tabuleiro já se afastou do vértice na quina de dentro do cartão.
    const slope = Math.max(0, Math.min(1, (d.x - w - 6) / d.w));
    const low = Math.min(d.y + d.down * (1 - slope) + 6, innerHeight - 136 - half * tall);
    this.cards.forEach(({ el }, p) => {
      el.classList.remove('plate');
      el.classList.toggle('r', p >= half);
      el.style.transform = '';
      const top = low + (p < half ? p : p - half) * tall;
      el.style.top = `${top}px`;
      this.heaps[p]?.place(facing({ x: p < half ? 10 : innerWidth - 10 - 138, y: top + 70 - 40, w: 138, h: 37 }, 21, p >= half));
    });
    this.world.shields = this.cards.map((_, p) => {
      const [x, y] = [p < half ? 0 : innerWidth - w - 14, low + (p < half ? p : p - half) * tall - 8];
      return [[x, y], [x + w + 14, y], [x + w + 14, y + tall + 8], [x, y + tall + 8]];
    });
    this.under = low + half * tall;
    this.el.style.setProperty('--duel', `${start}px`);
  }

  /** Dica com o valor do imóvel sob o mouse. */
  private point(tile: number | null, x: number, y: number) {
    const s = this.state;
    const t = tile === null ? null : this.tiles[tile];
    this.hint.hidden = !s || !t || (t.kind !== 'lot' && t.kind !== 'mall');
    if (this.hint.hidden || !s || !t || tile === null) return;
    const d = s.deeds[tile];
    const free = d.owner === null;
    const key = `${tile} ${d.owner} ${d.level} ${s.rent[tile]} ${s.boost[tile]} ${d.dark > s.round}`;
    if (this.hint.dataset.key !== key) {
      this.hint.dataset.key = key;
      const row = (k: string, v: string) => h('p', null, h('span', null, k), h('b', null, v));
      this.hint.style.setProperty('--g', t.group < 0 ? '#6f5a9e' : color(t));
      this.hint.replaceChildren(
        h('h3', null, t.name),
        row(free ? 'À venda por' : 'Valor', money(free ? t.price : s.value[tile])),
        d.dark > s.round ? row('Sem luz', `volta na rodada ${d.dark}`) : row('Aluguel', money(free ? Math.floor(t.rent[0] * s.boost[tile]) : s.rent[tile])),
        free ? '' : h('p', { class: 'of', style: `--c:${PLAYER[d.owner!]}` }, h('i', { class: 'dot' }), h('span', null, this.name(d.owner!)), t.kind === 'lot' ? h('b', null, ['Terreno', '1 casa', '2 casas', '3 casas', 'Hotel'][d.level]) : ''),
        d.cups > 0 ? h('p', { class: 'hot' }, `Sede da Copa: aluguel ${this.cupOf(d.cups)}×`) : '');
    }
    const { offsetWidth: w, offsetHeight: tall } = this.hint;
    this.hint.style.left = `${Math.min(innerWidth - w - 8, x + 18)}px`;
    this.hint.style.top = `${y + 20 + tall > innerHeight ? y - tall - 12 : y + 20}px`;
  }

  /** Ao passar o mouse no cartão de um jogador: os imóveis dele em miniatura. */
  private peek(p: number) {
    const s = this.state;
    if (!s) return;
    const own = this.owned(p).sort((a, b) => ((this.tiles[a].group + 9) % 9) - ((this.tiles[b].group + 9) % 9) || a - b);
    const act = this.acts[p] ?? '';
    const note = this.cards[p].note.textContent || act.slice(0, 1).toUpperCase() + act.slice(1);
    this.hint.dataset.key = `p${p}`;
    this.hint.style.setProperty('--g', PLAYER_TEXT[p]);
    this.hint.replaceChildren(
      h('h3', null, this.name(p), h('small', null, s.players[p].out ? 'Fora do jogo' : `Patrimônio ${money(s.net[p])}`)),
      note ? h('p', { class: 'last' }, note) : '',
      own.length
        ? h('ul', { class: 'minis', style: `--n:${Math.min(own.length, 6)}` }, own.map((i) => {
            const t = this.tiles[i];
            const d = s.deeds[i];
            return h('li', { style: `--g:${color(t)}` }, art(t.kind === 'mall' ? 'mall' : BUILT[d.level], PLAYER[p]), h('b', null, t.name), d.cups > 0 ? h('i', null, `${this.cupOf(d.cups)}×`) : '');
          }))
        : h('p', { class: 'last' }, 'Nenhum imóvel ainda.'));
    this.hint.hidden = false;
    const r = this.cards[p].el.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: tall } = this.hint;
    this.hint.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    this.hint.style.top = `${r.top - tall - 8 > 8 ? r.top - tall - 8 : Math.min(innerHeight - tall - 8, r.bottom + 8)}px`;
  }

  private placeTip() {
    const { x, y, r } = this.world.cupAt();
    this.tip.style.left = `${Math.min(innerWidth - (innerWidth < 900 ? 58 : 104), x)}px`;
    // Em tela pequena, a dica desce até depois dos cartões que ladeiam o copo.
    this.tip.style.top = `${Math.max(y + r * 0.8, this.under)}px`;
  }

  /** Um toque no tabuleiro escolhe o destino, quando há o que escolher, ou abre a ficha da casa. */
  private pick(tile: number | null) {
    if (tile !== null && this.options().includes(tile)) {
      if (this.state!.phase.k === 'debt') this.selling = this.selling.includes(tile) ? this.selling.filter((i) => i !== tile) : [...this.selling, tile];
      else {
        this.choice = tile;
        this.picking = true;
      }
      this.stay();
      this.drawAll();
      return;
    }
    const kind = tile === null ? null : this.tiles[tile].kind;
    this.open(tile !== null && (kind === 'lot' || kind === 'mall') ? { k: 'tile', tile } : null);
  }

  /** Casas entre as quais o jogador precisa escolher agora. */
  private options(): number[] {
    const s = this.state;
    if (!s || !this.acting || s.trade || this.busy) return [];
    if (s.phase.k === 'debt') return s.phase.amount > s.players[this.me].money ? this.owned(this.me) : [];
    return s.phase.k === 'host' ? s.can.host : s.phase.k === 'pick' ? s.can.pick : s.phase.k === 'roll' ? s.can.ride : [];
  }

  /** Quanto a Copa de número `n` multiplica o aluguel da sede. */
  private cupOf = (n: number) => 1 + Math.min(5, n);

  private owned(p: number) {
    return this.tiles.map((_, i) => i).filter((i) => this.state!.deeds[i].owner === p);
  }

  /** O banco paga metade do valor. */
  private sale = (i: number) => Math.floor(this.state!.value[i] / 2);

  /** Na hora de vender, cada imóvel mostra no tabuleiro quanto o banco paga; em tela pequena, só a marca de escolhido. */
  private drawPrices() {
    const wide = innerWidth >= 900;
    this.prices.classList.toggle('dots', !wide);
    this.prices.replaceChildren(...(this.state?.phase.k === 'debt' ? this.options() : []).map((i) => {
      const [x, y] = this.world.tileOnScreen(i);
      const on = this.selling.includes(i);
      return h('button', { type: 'button', style: `left:${x}px;top:${y}px`, 'aria-pressed': String(on), 'aria-label': `Vender ${this.tiles[i].name} por ${money(this.sale(i))}`, onclick: () => this.pick(i) }, `${on ? '✓' : ''}${wide ? `${on ? ' ' : ''}${money(this.sale(i))}` : ''}`);
    }));
  }

  /** Mexeu nos comandos na sua vez: está pensando, não ausente. */
  private stay = () => {
    const s = this.state;
    if (!s || this.held || this.busy || s.actor !== this.me || s.phase.k === 'over' || passing(s)) return;
    this.held = true;
    this.span = this.room.options.turnTime * 1000;
    this.due = Date.now() + this.span;
    this.send({ t: 'hold' });
  };

  private key = (e: KeyboardEvent) => {
    if (e.repeat || (e.target instanceof HTMLElement && e.target.closest('input, select, button, dialog'))) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!this.busy) this.el.querySelector<HTMLButtonElement>('.play:not([hidden]) button.main:not(:disabled), .bar button.main:not(:disabled)')?.click();
    } else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      if (this.step(e.code === 'ArrowRight' ? 1 : -1)) e.preventDefault();
    } else if (e.code === 'Escape') {
      this.showMixer(false);
      this.open(null);
    }
  };

  private leave() {
    const playing = this.room.you >= 0 && this.state?.phase.k !== 'over' && !this.state?.players[this.room.you]?.out;
    if (!playing) return this.send({ t: 'leave' });
    const d = dialog('Sair da partida?', h('p', null, 'O computador assume o seu lugar e você não poderá voltar a ele.'),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => { d.close(); this.send({ t: 'leave' }); } }, 'Sair'), h('button', { onclick: () => d.close() }, 'Continuar jogando')));
  }

  private name = (p: number) => this.state?.players[p]?.name ?? this.room.seats[p]?.name ?? '';
  private face = (p: number) => portrait(this.room.seats[p]?.pawn ?? p, p);
  private chip = (p: number) => h('i', { class: 'chip', style: `--c:${PLAYER[p]}` }, this.face(p));
  private get me() {
    return this.room.you;
  }
  private get myTurn() {
    return !!this.state && this.state.turn === this.me && this.state.phase.k !== 'over';
  }

  /** A decisão do momento é minha: na minha vez, ou respondendo a uma disputa. */
  private get acting() {
    return !!this.state && this.state.actor === this.me && this.state.phase.k !== 'over';
  }

  // ---- entrada de dados ----

  setRoom(room: RoomInfo) {
    this.room = room;
    this.drawAudience();
    this.drawPeople();
    if (this.state?.phase.k === 'over') this.drawBar();
    this.drawNext();
  }

  /** Outra partida com a mesma sala. */
  restart() {
    document.querySelectorAll('dialog').forEach((d) => d.close());
    this.overShown = false;
    this.why = this.panel = this.next = this.match = null;
    this.board.hidden = true;
    this.acts = [];
    this.cards = [];
    for (const o of this.heaps) o.stop();
    this.heaps = [];
    this.el.querySelector('.drawn')?.remove();
    this.log.replaceChildren();
    this.feed.hidden = this.memo.hidden = this.notice.hidden = true;
    this.world.pawns = this.room.seats.map((s) => s.pawn);
    this.world.reset();
  }

  setState(state: GameState, due: number) {
    const before = this.state;
    this.state = state;
    this.el.classList.remove('holding');
    this.due = passing(state) ? 0 : due;
    this.span = Math.max(1, due - Date.now());
    this.money = state.players.map((p) => p.money);
    this.round.replaceChildren(h('b', null, this.room.code === 'TREINO' ? 'Treino' : `Sala ${this.room.code}`), `Rodada ${state.round}${state.maxRounds ? ` de ${state.maxRounds}` : ''}`);
    const ph = state.phase;
    if (ph.k === 'duel') {
      const who: [number, number] = [state.turn, state.deeds[ph.tile].owner!];
      // Depois da primeira rodada, a soma anterior fica à vista até o próximo lançamento.
      this.match = { ...(this.match ?? { sums: [ph.thrown, null] }), who, tile: ph.tile, wins: ph.wins, text: state.actor === this.me ? 'Sua vez de lançar' : `Vez de ${this.name(state.actor)} lançar` };
    } else this.match = null;
    this.drawMatch();
    this.choice = this.plan = null;
    this.selling = [];
    this.picking = this.held = false;
    if (this.panel?.k === 'trade' && (!this.myTurn || !state.can.trade.length)) this.panel = null;
    if (this.acting && !state.trade && before && before.actor !== state.actor) sfx.turn();
    this.drawAll();
    if (ph.k === 'over' && !this.overShown) {
      this.overShown = true;
      this.result(ph.winner);
    }
  }

  setBusy(busy: boolean) {
    this.busy = busy;
    if (busy) this.el.classList.remove('holding');
    this.drawBar();
    this.drawSide();
  }

  private line(li: HTMLElement) {
    this.log.append(li);
    while (this.log.children.length > 150) this.log.firstChild!.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  /** Texto, dinheiro e som de um acontecimento, em paralelo à animação da mesa. */
  async event(ev: GameEvent, next: GameEvent | undefined) {
    const text = this.describe(ev);
    const actor = ev.e === 'over' ? ev.winner : ev.p;
    if (ev.e === 'turn') this.acts = [];
    const tellIt = () => {
      if (text) this.acts[actor] = text;
      this.drawNote(actor);
      if (text) this.line(h('li', null, h('b', { style: `color:${PLAYER_TEXT[actor]}` }, this.name(actor)), ` ${text}`));
    };
    // A carta só é contada depois de aberta.
    if (ev.e !== 'card') tellIt();
    // Cobrança que virou dívida ou falência ainda não saiu do bolso.
    const unpaid = next?.e === 'debt' || next?.e === 'out';
    /** Do banco para o jogador ou, com valor negativo, dele para o banco. */
    const pay = (p: number, v: number) => (v > 0 ? this.transfer(null, p, v) : this.transfer(p, null, -v));
    if (ev.e === 'turn') this.doubled = false;
    if (ev.e === 'dice' && !ev.duel) this.doubled = ev.a === ev.b;
    switch (ev.e) {
      case 'salary': pay(ev.p, ev.v); sfx.gain(); break;
      case 'buy': case 'build': case 'ride': pay(ev.p, -ev.v); break;
      case 'host':
        pay(ev.p, -ev.v);
        void this.tell(this.tiles[ev.tile], ev.from === null || ev.from === ev.tile ? 'Sede da Copa do Mundo' : `A Copa saiu de ${this.tiles[ev.from].name}`, `Aluguel ${ev.boost} vezes maior`);
        break;
      case 'duel':
        sfx.duel();
        this.match = { who: [ev.p, ev.to], tile: ev.tile, sums: [null, null], wins: [0, 0], text: `${this.name(ev.p)} quer o imóvel de ${this.name(ev.to)}` };
        this.drawMatch();
        break;
      case 'dice': {
        const m = this.match;
        if (!ev.duel || !m) break;
        // `ev.s` é a semente da animação, não a soma.
        const sum = ev.a + ev.b;
        m.sums = ev.p === m.who[0] ? [sum, null] : [m.sums[0], sum];
        m.text = `${this.name(ev.p)} tirou ${sum}`;
        this.drawMatch();
        break;
      }
      case 'clash':
        if (!this.match) break;
        Object.assign(this.match, { sums: ev.sums, wins: ev.wins, text: ev.won === null ? 'Empate: a rodada se repete' : `${this.name(ev.won)} venceu a rodada` });
        (ev.won === null ? sfx.card : sfx.gain)();
        this.drawMatch();
        break;
      case 'kept':
        (ev.to === this.me ? sfx.bad : sfx.good)();
        this.finish(ev.p, `${this.name(ev.p)} defendeu o imóvel`);
        break;
      case 'takeover':
        this.transfer(ev.p, ev.to, ev.v);
        (ev.to === this.me ? sfx.bad : sfx.good)();
        this.finish(ev.p, `${this.name(ev.p)} levou o imóvel por ${money(ev.v)}`);
        break;
      case 'sell': pay(ev.p, ev.v); break;
      case 'quake':
        this.shake();
        void this.tell(this.tiles[ev.tile], ev.p === ev.to ? 'Terremoto' : `Terremoto no imóvel de ${this.name(ev.to)}`, 'Veio tudo abaixo: está à venda', 2700);
        break;
      case 'fire':
        void this.tell(this.tiles[ev.tile], ev.p === ev.to ? 'Incêndio' : `Incêndio no imóvel de ${this.name(ev.to)}`, ev.level ? `${ev.level === 3 ? 'O hotel virou' : ev.level > 1 ? 'Restaram' : 'Restou'} ${houses(ev.level)}` : 'Restou só o terreno', 2500);
        break;
      case 'dark': void this.tell(this.tiles[ev.tile], ev.p === ev.to ? 'Apagão' : `Apagão no imóvel de ${this.name(ev.to)}`, `${ev.v} rodadas sem aluguel`, 1800); break;
      case 'party': sfx.good(); void this.tell(this.tiles[ev.tile], `Tem festa no imóvel de ${this.name(ev.p)}`, 'O aluguel subiu', 1800); break;
      case 'bet':
        (ev.won ? sfx.good : sfx.bad)();
        this.notice.replaceChildren(h('div', { style: `--g:${ev.won ? '#1f7a48' : '#98402c'}` }, h('small', null, `${this.name(ev.p)} apostou no ${ev.even ? 'par' : 'ímpar'}`), h('h2', null, ev.won ? 'Acertou!' : 'Errou!'), h('strong', null, `${ev.won ? '+' : '−'}${money(ev.v)}`)));
        this.notice.hidden = false;
        pay(ev.p, ev.won ? ev.v : -ev.v);
        await wait(1600);
        this.notice.hidden = true;
        break;
      case 'gift': ev.to.forEach((o) => this.transfer(ev.p, o, ev.v)); sfx.gain(); break;
      case 'rent':
        if (!unpaid) this.transfer(ev.p, ev.to, ev.v);
        (ev.to === this.me ? sfx.gain : sfx.loss)();
        void this.tell(this.tiles[ev.tile], ev.p === this.me ? `Você caiu no imóvel de ${this.name(ev.to)}` : ev.to === this.me ? `${this.name(ev.p)} caiu no seu imóvel` : `${this.name(ev.p)} caiu no imóvel de ${this.name(ev.to)}`,
          ev.share === 0 ? 'Aluguel de graça, pela carta!' : !ev.v ? 'Sem luz, sem aluguel' : `Aluguel de ${money(ev.v)}${ev.share === 100 ? '' : ev.share < 100 ? ', com desconto' : ', mais caro pela carta'}`);
        break;
      case 'tax':
        if (!unpaid) pay(ev.p, -ev.v);
        sfx.loss();
        void this.tell(this.tiles[ev.tile], this.name(ev.p), `Imposto de ${money(ev.v)}`);
        break;
      case 'free': if (ev.v) pay(ev.p, -ev.v); break;
      case 'skip':
        if (ev.short) void this.tell(this.tiles[ev.tile], this.name(ev.p), `Sem dinheiro: custa ${money(this.tiles[ev.tile].price)}`);
        break;
      case 'paid': this.transfer(ev.p, ev.to, ev.v); break;
      case 'deal': ev.cash < 0 ? this.transfer(ev.to, ev.p, -ev.cash) : this.transfer(ev.p, ev.to, ev.cash); sfx.gain(); break;
      case 'monopoly': {
        sfx.win();
        const names = ev.tiles.map((i) => this.tiles[i].name);
        this.memo.className = 'memo monopoly';
        this.memo.style.setProperty('--g', color(this.tiles[ev.tiles[0]]));
        this.memo.replaceChildren(h('small', null, this.chip(ev.p), h('b', null, ev.p === this.me ? 'Você fechou o grupo' : `${this.name(ev.p)} fechou o grupo`)), h('h2', null, 'Monopólio!'),
          h('ul', null, names.map((n, k) => h('li', { style: `animation-delay:${0.25 + k * 0.18}s` }, n))), h('strong', null, 'Aluguel em dobro nos terrenos do grupo'));
        this.memo.hidden = false;
        this.confetti([PLAYER[ev.p], color(this.tiles[ev.tiles[0]]), '#ffd23f', '#ffffff']);
        await wait(MONOPOLY_MS);
        this.memo.hidden = true;
        break;
      }
      case 'over': this.why = ev.why; sfx.win(); break;
      case 'card':
        // Primeiro, quem está pegando; a carta abre quando chega à frente da tela.
        this.notice.replaceChildren(h('div', { class: 'taking', style: `--g:${PLAYER_TEXT[ev.p]};--c:${PLAYER[ev.p]}` }, this.chip(ev.p),
          h('span', null, h('small', null, 'Sorte ou Azar'), h('h2', null, ev.p === this.me ? 'Você está pegando uma carta' : `${this.name(ev.p)} está pegando uma carta`))));
        this.notice.classList.add('high');
        this.notice.hidden = false;
        await wait(CARD_MS.pick);
        this.notice.hidden = true;
        this.notice.classList.remove('high');
        (ev.good ? sfx.good : sfx.bad)();
        tellIt();
        // O texto está escrito na própria carta. Parada, ela passa para a frente dos cartões dos jogadores.
        if (this.world.card) {
          const { face, x, y, h: tall } = this.world.card;
          face.className = 'drawn';
          face.style.cssText = `left:${x}px;top:${y}px;height:${tall}px`;
          face.setAttribute('role', 'img');
          face.setAttribute('aria-label', `${ev.good ? 'Sorte' : 'Azar'}: ${ev.text}`);
          this.el.append(face);
        }
        await wait(CARD_MS.read);
        this.el.querySelector('.drawn')?.remove();
        // O que se paga aos adversários sai no lance seguinte.
        if (ev.v && !unpaid && next?.e !== 'gift') pay(ev.p, ev.v);
        break;
      case 'out':
        this.flow(ev.p, -this.money[ev.p]);
        if (!ev.owed) break;
        sfx.loss();
        this.memo.className = 'memo bad';
        this.memo.replaceChildren(h('h2', null, 'Falência'), h('small', null, this.name(ev.p)),
          h('p', null, ev.to === null ? `Não tinha como pagar ${money(ev.owed)}. Os imóveis voltam a ficar à venda.`
            : `Tudo foi vendido ao banco. ${this.name(ev.to)} recebeu ${money(ev.v)} dos ${money(ev.owed)} do aluguel.`),
          ev.to !== null && ev.v < ev.owed ? h('strong', null, `Prejuízo de ${money(ev.owed - ev.v)}`) : '');
        this.memo.hidden = false;
        if (ev.to !== null) this.transfer(ev.p, ev.to, ev.v, false);
        await wait(2700);
        this.memo.hidden = true;
        break;
    }
  }

  /** Placar da disputa: quem, quantas rodadas cada um ganhou e a soma do momento. */
  private drawMatch() {
    const m = this.match;
    this.board.hidden = !m;
    if (!m) return;
    const t = this.tiles[m.tile];
    const side = (k: 0 | 1) => h('div', { class: 'side-of', style: `--c:${PLAYER[m.who[k]]}` }, this.chip(m.who[k]),
      h('span', null, h('b', null, m.who[k] === this.me ? 'Você' : this.name(m.who[k])), h('span', { class: 'wins', role: 'img', 'aria-label': `${m.wins[k]} de 2 rodadas` }, h('i', { class: m.wins[k] > 0 ? 'on' : null }), h('i', { class: m.wins[k] > 1 ? 'on' : null }))));
    const sum = (k: 0 | 1) => h('strong', { class: m.sums[k] !== null && m.sums[1 - k] !== null && m.sums[k]! > m.sums[1 - k]! ? 'top-sum' : null }, m.sums[k] ?? '–');
    this.board.replaceChildren(
      h('header', { style: `--g:${color(t)}` }, h('b', null, `Disputa por ${t.name}`), h('small', null, 'Melhor de três')),
      h('div', { class: 'score' }, side(0), h('p', null, sum(0), h('small', null, '×'), sum(1)), side(1)),
      h('p', { class: 'fine' }, m.text));
  }

  private finish(winner: number, text: string) {
    if (!this.match) return;
    this.match.text = text;
    this.drawMatch();
    this.board.style.setProperty('--win', PLAYER_TEXT[winner]);
    this.board.classList.add('done');
    setTimeout(() => this.board.classList.remove('done'), 1500);
  }

  /** Aviso curto do que acabou de acontecer na casa. */
  private async tell(t: Tile, who: string, what: string, ms = 1600) {
    const box = h('div', { style: `--g:${t.kind === 'lot' ? GROUP[t.group] : '#6f5a9e'}` }, h('small', null, who), h('h2', null, t.name), h('strong', null, what));
    this.notice.replaceChildren(box);
    this.notice.hidden = false;
    await wait(ms);
    if (box.isConnected) this.notice.hidden = true;
  }

  /** Onde o dinheiro de um jogador sai ou chega: o retrato dele, ou o Banco Central. */
  private purse(p: number | null): number[] {
    if (p === null) return this.world.bankOnScreen();
    const r = this.cards[p].el.querySelector('.chip')!.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }

  /** Cédulas voam de um para o outro; `null` é o banco. O saldo de quem recebe só muda quando elas chegam. */
  private transfer(from: number | null, to: number | null, v: number, debit = true) {
    if (!v) return;
    if (from !== null && debit) this.flow(from, -v);
    const s = this.state;
    // Um estado novo já traz o saldo final.
    const land = () => to !== null && this.state === s && this.flow(to, v);
    if (document.hidden || !this.cards.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return void land();
    const [x0, y0] = this.purse(from);
    const [x1, y1] = this.purse(to);
    const arc = Math.min(150, 50 + Math.hypot(x1 - x0, y1 - y0) * 0.16);
    const fly = (el: HTMLElement, delay: number, side: number, spin: number) => {
      this.bills.append(el);
      const path = Array.from({ length: 13 }, (_, i) => {
        const k = i / 12;
        const e = k * k * (3 - 2 * k);
        const bump = Math.sin(k * Math.PI);
        return { transform: `translate(${x0 + (x1 - x0) * e + side * bump}px, ${y0 + (y1 - y0) * e - arc * bump + side * 0.5 * bump}px) translate(-50%, -50%) rotate(${spin * bump}deg) scale(${0.55 + 0.6 * bump})`, opacity: i === 0 || i === 12 ? 0.2 : 1 };
      });
      const a = el.animate(path, { duration: 700, delay, fill: 'both' });
      a.onfinish = a.oncancel = () => el.remove();
    };
    // As cédulas que somam o valor; se forem muitas, só as maiores.
    for (const [i, worth] of change(v).slice(0, 9).entries()) fly(bill(worth), i * 35, (((i * 5) % 7) - 3) * 9, (((i * 3) % 5) - 2) * 22);
    fly(h('b', null, money(v)), 60, 0, 0);
    setTimeout(land, 680);
  }

  /** Os cartões tremem junto com a mesa. */
  private shake() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const path = Array.from({ length: 22 }, (_, k) => ({ transform: `translate(${(Math.random() - 0.5) * (22 - k) * 0.7}px, ${(Math.random() - 0.5) * (22 - k) * 0.7}px)` }));
    for (const el of [this.people, this.wads]) el.animate(path, 1500);
  }

  /** Chuva de papel picado sobre a mesa. */
  private confetti(colors: string[]) {
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < 70; i++) {
      const el = h('s', { style: `background:${colors[i % colors.length]}` });
      this.bills.append(el);
      const x = Math.random() * innerWidth;
      const a = el.animate([{ transform: `translate(${x}px, -20px) rotate(0deg)` }, { transform: `translate(${x + (Math.random() - 0.5) * 220}px, ${innerHeight + 20}px) rotate(${(Math.random() - 0.5) * 1400}deg) rotateX(${Math.random() * 900}deg)` }],
        { duration: 1700 + Math.random() * 1300, delay: Math.random() * 500, easing: 'cubic-bezier(.3,.1,.7,1)', fill: 'both' });
      a.onfinish = a.oncancel = () => el.remove();
    }
  }

  private flow(p: number, v: number) {
    if (!v || !this.cards[p]) return;
    this.money[p] += v;
    const { cash } = this.cards[p];
    cash.textContent = money(this.money[p]);
    this.drawWad(p);
    const f = h('i', { class: v > 0 ? 'up' : 'down' }, `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString('pt-BR')}`);
    cash.after(f);
    setTimeout(() => f.remove(), 1500);
  }

  private describe(ev: GameEvent): string {
    const t = (i: number) => this.tiles[i].name;
    const to = (p: number | null) => (p === null ? 'ao banco' : `a ${this.name(p)}`);
    switch (ev.e) {
      case 'dice': return ev.duel ? `tirou ${ev.a + ev.b} na disputa.` : `tirou ${ev.a} e ${ev.b}.${ev.a === ev.b ? ' Dupla!' : ''}`;
      case 'salary': return `passou pela Partida e recebeu ${money(ev.v)} do Banco Central.`;
      case 'buy': return `comprou ${t(ev.tile)}${ev.level ? ` com ${ev.level} ${ev.level > 1 ? 'casas' : 'casa'}` : ''} por ${money(ev.v)}.`;
      case 'skip': return ev.short ? `não tinha dinheiro para comprar ${t(ev.tile)}.` : `não comprou ${t(ev.tile)}.`;
      case 'build': return ev.level === 4 ? `inaugurou um hotel em ${t(ev.tile)}!` : `agora tem ${ev.level} ${ev.level > 1 ? 'casas' : 'casa'} em ${t(ev.tile)}.`;
      case 'takeover': return `ganhou a disputa e levou ${t(ev.tile)} de ${this.name(ev.to)} por ${money(ev.v)}!`;
      case 'duel': return `desafiou ${this.name(ev.to)} nos dados por ${t(ev.tile)}.`;
      case 'kept': return `ganhou a disputa e continua com ${t(ev.tile)}.`;
      case 'host': return `levou a Copa para ${t(ev.tile)}: aluguel ${ev.boost} vezes maior.${ev.from !== null && ev.from !== ev.tile ? ` ${t(ev.from)} deixa de ser sede.` : ''}`;
      case 'monopoly': return `tem o monopólio de ${list(ev.tiles.map(t))}: aluguel em dobro!`;
      case 'ticket': return 'está na Rodoviária e pode viajar na próxima jogada.';
      case 'ride': return `viajou para ${t(ev.tile)}.`;
      case 'sell': return ev.forced ? `teve ${t(ev.tile)} desapropriado e recebeu ${money(ev.v)}.` : `vendeu ${t(ev.tile)} ao banco por ${money(ev.v)}.`;
      case 'cupLeft': return `vendeu a sede, e a Copa saiu de ${t(ev.tile)}. A próxima vale ${ev.boost} vezes.`;
      case 'quake': return ev.p === ev.to ? `perdeu ${t(ev.tile)} no terremoto.` : `viu o terremoto derrubar ${t(ev.tile)}, de ${this.name(ev.to)}.`;
      case 'fire': return ev.p === ev.to ? `perdeu um andar em ${t(ev.tile)} no incêndio.` : `pôs fogo em ${t(ev.tile)}, de ${this.name(ev.to)}.`;
      case 'dark': return ev.p === ev.to ? `ficou sem luz em ${t(ev.tile)}.` : `deixou ${t(ev.tile)}, de ${this.name(ev.to)}, sem luz.`;
      case 'party': return `levou a festa para ${t(ev.tile)}.`;
      case 'bet': return `apostou no ${ev.even ? 'par' : 'ímpar'} e ${ev.won ? 'ganhou' : 'perdeu'} ${money(ev.v)}.`;
      case 'gift': return `deu ${money(ev.v)} a ${list(ev.to.map((o) => this.name(o)))}.`;
      case 'rent': return !ev.v ? `caiu em ${t(ev.tile)} e não pagou aluguel.` : `deve ${money(ev.v)} de aluguel a ${this.name(ev.to)} por ${t(ev.tile)}.`;
      case 'tax': return `pagou ${money(ev.v)} de IPTU.`;
      case 'card': return `${ev.good ? 'teve sorte' : 'deu azar'}: ${ev.text}`;
      case 'jail': return 'ficou preso na fila do Na Hora.';
      case 'stay': return 'continua esperando no Na Hora.';
      case 'free': return { bail: 'pagou o despachante e saiu do Na Hora.', pass: 'usou o agendamento e saiu do Na Hora.', double: 'tirou dupla e saiu do Na Hora.', third: 'teve a senha chamada e saiu do Na Hora.' }[ev.how];
      case 'debt': return `precisa levantar ${money(ev.v)} para pagar ${to(ev.to)}.`;
      case 'paid': return `quitou ${money(ev.v)} ${to(ev.to)}.`;
      case 'offer': return `propôs um negócio a ${this.name(ev.to)}.`;
      case 'noDeal': return `ouviu um não de ${this.name(ev.to)}.`;
      case 'withdrawn': return 'retirou a proposta.';
      case 'deal': {
        const got = [...ev.take.map(t), ...(ev.cash < 0 ? [money(-ev.cash)] : [])];
        const gave = [...ev.give.map(t), ...(ev.cash > 0 ? [money(ev.cash)] : [])];
        return `fechou negócio com ${this.name(ev.to)}: recebeu ${list(got) || 'nada'} e deu ${list(gave) || 'nada'}.`;
      }
      case 'out': return !ev.owed ? 'saiu do jogo. Os imóveis voltam ao banco.'
        : ev.to === null ? 'faliu. Os imóveis voltam ao banco.'
          : `faliu. Com tudo vendido, ${this.name(ev.to)} recebeu ${money(ev.v)} dos ${money(ev.owed)} devidos.`;
      case 'over': return 'venceu a partida!';
      default: return '';
    }
  }

  // ---- desenho ----

  private drawAll() {
    this.drawPeople();
    this.drawBar();
    this.drawSide();
  }

  private drawPeople() {
    const s = this.state;
    if (!s) return;
    if (this.cards.length !== s.players.length) {
      this.cards = s.players.map((_, p) => {
        const c = { cash: h('strong'), tag: h('small', { class: 'tag-line' }), note: h('small', { class: 'say' }), time: h('u') };
        const el = h('button', { class: 'person', type: 'button', style: `--c:${PLAYER[p]};--d:${PLAYER_TEXT[p]}`, 'aria-pressed': 'false', onclick: () => this.open(this.panel?.k === 'folio' && this.panel.p === p ? null : { k: 'folio', p }) },
          this.chip(p), h('span', { class: 'id' }, h('b', null, this.name(p)), c.tag), h('span', { class: 'cash' }, c.cash), c.note, c.time);
        el.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && this.peek(p));
        el.addEventListener('pointerleave', () => (this.hint.hidden = true));
        return { el, ...c };
      });
      this.people.replaceChildren(...this.cards.map((c) => c.el));
      for (const o of this.heaps) o.stop();
      this.heaps = [];
      const of = this.cards;
      void faces.then((map) => {
        if (this.cards !== of) return;
        this.heaps = of.map(() => new Heap(map));
        this.wads.replaceChildren(...this.heaps.map((o) => o.el));
        of.forEach((_, p) => this.drawWad(p));
        this.seat();
      });
      this.measure();
    }
    this.cards.forEach((c, p) => {
      const pl = s.players[p];
      const seat = this.room.seats[p];
      const now = s.actor === p && s.phase.k !== 'over';
      c.el.classList.toggle('now', now);
      if (now) c.el.setAttribute('aria-current', 'true');
      else c.el.removeAttribute('aria-current');
      c.el.classList.toggle('out', pl.out);
      c.el.setAttribute('aria-label', `${pl.name}, ${pl.out ? 'fora do jogo' : money(pl.money)}. Destacar propriedades.`);
      c.cash.textContent = pl.out ? 'Fora do jogo' : money(this.money[p]);
      this.drawWad(p);
      c.tag.textContent = now ? (p === this.me ? 'Sua vez' : 'Na vez') : p === this.me ? 'você' : seat?.bot ? 'computador' : seat && !seat.online ? 'sem conexão' : '';
      this.drawNote(p);
    });
  }

  private drawWad(p: number) {
    this.heaps[p]?.set(this.state?.players[p]?.out ? [] : stash(Math.max(0, this.money[p])));
  }

  /** Linha de baixo do cartão: ameaça de vitória ou situação. O último lance aparece na dica do mouse. */
  private drawNote(p: number) {
    const s = this.state;
    const note = this.cards[p]?.note;
    if (!s || !note) return;
    const pl = s.players[p];
    const close = [...new Set(s.close[p].map(([, i]) => this.tiles[i].name))];
    if (pl.out || s.phase.k === 'over') return note.replaceChildren();
    if (close.length) return note.replaceChildren(h('em', null, `Vence com ${close.slice(0, 2).join(' ou ')}`));
    note.textContent = [
      pl.jail && 'Na fila do Na Hora',
      pl.ticket && 'Pode viajar',
      pl.share === 0 ? 'Próximo aluguel grátis' : pl.share < 100 ? 'Cupom de 50%' : pl.share > 100 && 'Próximo aluguel +50%',
      pl.passes && (pl.passes > 1 ? `${pl.passes} agendamentos` : '1 agendamento'),
    ].filter(Boolean).join(', ');
  }

  private tickClock() {
    const s = this.state;
    this.cards.forEach((c, p) => {
      const left = s && s.actor === p && s.phase.k !== 'over' && this.due ? Math.max(0, this.due - Date.now()) : 0;
      c.time.style.transform = `scaleX(${Math.min(1, left / this.span)})`;
      c.time.classList.toggle('late', left > 0 && left < 10_000);
    });
  }

  private act = (action: Extract<ClientMsg, { t: 'act' }>['action']) => this.send({ t: 'act', action });

  private button = (label: string, onclick: () => void, main = false, disabled = false) =>
    h('button', { type: 'button', class: main ? 'main' : null, disabled, onclick }, label);

  /** Chave de lançamento automático, à mão durante toda a partida. */
  private flag() {
    return h('label', { class: 'switch' },
      h('input', { type: 'checkbox', role: 'switch', checked: this.hands, onchange: (e: Event) => {
        this.hands = (e.target as HTMLInputElement).checked;
        store.set('auto', this.hands ? '1' : '0');
        this.drawBar();
      } }), 'Dados automáticos');
  }

  /** Barra de baixo: lançar, encerrar e de quem é a vez. As decisões vão para o cartão. */
  private drawBar() {
    const s = this.state;
    if (!s) return;
    clearTimeout(this.auto);
    const ph = s.phase;
    const pl = s.players[this.me];
    const rolling = !this.busy && this.acting && !s.trade && (ph.k === 'roll' || ph.k === 'duel');
    this.world.arm(rolling && !this.picking);
    this.tip.hidden = !rolling || this.picking;
    this.tip.textContent = 'Segure o copo e chacoalhe';
    this.drawTurn();
    this.drawPlay();
    this.bar.classList.toggle('quiet', this.busy);
    this.drawPrices();
    if (this.busy) return;

    const btn = this.button;
    const say = (...x: (string | Node)[]) => h('p', null, ...x);
    let out: (Node | false)[] = [];
    if (ph.k === 'over') {
      out = [say(`${this.name(ph.winner)} venceu.`),
        ...this.after(),
        btn('Ver resultado', () => this.result(ph.winner))];
    } else if (this.play.hidden) {
      const seated = !!pl && !pl.out;
      if (s.trade) {
        out = [say(h('b', null, this.name(s.trade.from)), ' fez uma proposta a ', h('b', null, this.name(s.trade.to)), '.'), s.trade.from === this.me && btn('Retirar proposta', () => this.act({ a: 'cancel' }))];
      } else if (!this.acting) {
        const turn = h('p', { class: 'whose', style: `--c:${PLAYER[s.actor]};--d:${PLAYER_TEXT[s.actor]}` }, this.chip(s.actor), h('span', null, this.me < 0 ? h('small', null, 'Você está na plateia') : pl?.out ? h('small', null, 'Você saiu do jogo') : null, 'Vez de ', h('b', null, this.name(s.actor))));
        out = [turn, seated && this.flag()];
      } else if (ph.k === 'duel') {
        out = [btn('Lançar dados da disputa', () => this.act({ a: 'roll' }), true), this.flag()];
        if (this.hands) this.auto = setTimeout(() => this.act({ a: 'roll' }), 1500);
      } else {
        const deal = s.can.trade.length > 0 && btn('Negociar', () => this.startTrade());
        if (ph.k === 'roll') {
          out = [btn(this.doubled ? 'Dupla! Lançar de novo' : 'Lançar dados', () => this.act({ a: 'roll' }), true), deal, this.flag()];
          // Ainda dá tempo de negociar ou de pegar o copo.
          if (this.hands && !this.panel) this.auto = setTimeout(() => this.act({ a: 'roll' }), deal ? 5000 : 1500);
        } else if (passing(s)) out = [say('Passando a vez…'), this.flag()];
        else out = [btn('Encerrar turno', () => this.act({ a: 'end' }), true), deal, btn('Meus imóveis', () => this.open({ k: 'folio', p: this.me }))];
      }
    }
    // Em tela larga, o que não pede ação sai do meio do tabuleiro: já está no alto.
    this.bar.classList.toggle('idle', !out.some((x) => x instanceof HTMLButtonElement) && !s.trade);
    this.bar.classList.toggle('mine', s.actor === this.me);
    this.bar.replaceChildren(...out.filter((x): x is Node => !!x));
  }

  private drawTurn() {
    const s = this.state!;
    const pl = s.players[this.me];
    const over = s.phase.k === 'over';
    this.whose.hidden = over;
    this.whose.style.setProperty('--c', PLAYER[s.actor]);
    this.whose.classList.toggle('mine', s.actor === this.me);
    this.whose.replaceChildren(this.chip(s.actor), h('span', null, s.actor === this.me ? 'Sua vez' : h('span', null, 'Vez de ', h('b', null, this.name(s.actor)))));
    this.hand.hidden = over || !pl || pl.out;
    const box = this.hand.querySelector('input');
    if (box) box.checked = this.hands;
    else this.hand.replaceChildren(this.flag());
  }

  // ---- cartão de ação ----

  /** Mostra o cartão quando há uma decisão minha a tomar. */
  private drawPlay() {
    const s = this.state!;
    const body = this.busy ? null : this.decision();
    this.play.hidden = !body;
    if (!body) {
      this.shown = '';
      return;
    }
    const key = JSON.stringify([this.picking, s.phase, s.round, s.players[this.me].pos, !!s.trade, s.phase.k === 'debt' && s.phase.amount > s.players[this.me].money]);
    const held = this.play.contains(document.activeElement) && document.activeElement?.tagName === 'SELECT';
    this.play.classList.toggle('fresh', key !== this.shown);
    this.shown = key;
    this.play.classList.toggle('picking', body.classList.contains('picker'));
    this.play.replaceChildren(body);
    if (held) this.play.querySelector('select')?.focus();
  }

  private card(o: { tone: string; over: string; title: string; tag?: Node | false; body?: (Node | false)[]; options: (Option | false)[]; foot?: Node[] }) {
    const options = o.options.filter((x): x is Option => !!x);
    return h('article', { class: 'sheet', style: `--g:${o.tone}` },
      h('header', null, h('div', null, h('small', null, o.over), h('h2', null, o.title)), o.tag),
      ...(o.body ?? []).filter((x): x is Node => !!x),
      h('div', { class: `choices n${options.length}` }, options.map((x) =>
        h('button', { type: 'button', class: x.main ? 'choice main' : 'choice', disabled: !!x.off, onclick: x.go },
          x.art, h('span', null, h('b', null, x.label), (x.off || x.note) && h('small', null, x.off || x.note)), x.price !== undefined && h('strong', null, money(x.price))))),
      o.foot?.length ? h('footer', null, ...o.foot) : null);
  }

  /**
   * Compra e obra: o jogador marca até onde quer construir, vê o aluguel e o preço, e confirma.
   * `built` é o nível que já é dele; na compra de um terreno livre, o próprio terreno entra na conta.
   */
  private works(tile: number, built: number) {
    const s = this.state!;
    const t = this.tiles[tile];
    const pl = s.players[this.me];
    const fresh = s.phase.k === 'buy';
    const cost = (n: number) => (fresh ? t.price : 0) + (n - built) * t.build;
    const times = fresh ? s.boost[tile] : s.rent[tile] ? s.rent[tile] / t.rent[built] : s.boost[tile];
    const locked = (n: number) => (n > s.cap ? (n === 4 ? 'Volte com 3 casas' : 'Depois da 1ª volta') : pl.money < cost(n) ? `Faltam ${money(cost(n) - pl.money)}` : '');
    const pick = this.plan ?? (fresh ? 0 : built + 1);
    const names = ['Terreno', '1 casa', '2 casas', '3 casas', 'Hotel'];
    const buy = () => this.act({ a: fresh ? 'buy' : 'build', houses: pick - built });
    return h('article', { class: 'sheet', style: `--g:${GROUP[t.group]}` },
      h('header', null, h('div', null, h('small', null, fresh ? 'Terreno livre' : 'Você voltou ao seu terreno'), h('h2', null, t.name)), h('span', { class: 'tag' }, `Você tem ${money(pl.money)}`)),
      h('div', { class: 'levels', role: 'radiogroup', 'aria-label': 'Até onde construir' }, names.map((name, n) => {
        const own = !fresh && n <= built;
        const why = own ? '' : locked(n);
        return h('button', { type: 'button', role: 'radio', class: own ? 'level own' : 'level', 'aria-checked': String(n === pick), disabled: own || !!why, onclick: () => { this.plan = n; this.drawPlay(); } },
          art(BUILT[n], PLAYER[this.me]), h('b', null, name), h('small', null, ...(own ? ['Já é seu'] : why ? [why] : [`${fresh ? 'Paga' : 'Obra'} `, h('b', null, money(cost(n)))])),
          h('small', { class: 'yield' }, 'Rende ', h('b', null, money(Math.floor(t.rent[n] * times)))), h('i', { class: 'check' }));
      })),
      times > 1 && h('p', null, h('span', { class: 'boost' }, `Em alta: aluguel ${times} vezes maior.`)),
      h('p', { class: 'sum' }, h('span', null, 'Cada visita rende ', h('b', null, money(Math.floor(t.rent[pick] * times)))), h('span', null, pick === 4 ? 'Hotel ninguém disputa' : h('span', null, 'Podem disputar por ', h('b', null, money((t.price + pick * t.build) * 2))))),
      h('button', { type: 'button', class: 'main big', disabled: !!locked(pick), onclick: buy }, locked(pick) || `${fresh ? 'Comprar' : 'Construir'} por ${money(cost(pick))}`),
      h('footer', null, this.button(fresh ? 'Não comprar' : 'Agora não', () => this.act({ a: 'skip' }))));
  }

  private who(p: number) {
    return h('span', { class: 'who', style: `--c:${PLAYER[p]}` }, this.face(p), this.name(p));
  }

  private decision(): HTMLElement | null {
    const s = this.state!;
    const ph = s.phase;
    const pl = s.players[this.me];
    if (!pl || ph.k === 'over') return null;
    const btn = this.button;
    const mine = PLAYER[this.me];
    const short = (v: number) => pl.money < v && `Faltam ${money(v - pl.money)}`;
    const line = (...x: (string | Node)[]) => h('p', null, ...x);

    if (s.trade) {
      const t = s.trade;
      if (t.to !== this.me) return null;
      const goods = (title: string, l: number[], cash: number) => h('div', null, h('h3', null, title), h('ul', null,
        l.map((i) => h('li', null, h('i', { style: `background:${color(this.tiles[i])}` }), this.tiles[i].name)),
        cash > 0 && h('li', { class: 'cash' }, money(cash)), !l.length && cash <= 0 && h('li', null, 'Nada')));
      return this.card({
        tone: '#24474b', over: 'Proposta de negócio', title: `${this.name(t.from)} quer negociar`, tag: this.who(t.from),
        body: [h('div', { class: 'swap' }, goods('Você recebe', t.give, t.cash), goods('Você entrega', t.take, -t.cash))],
        options: [
          { art: art('cash'), label: 'Aceitar', note: 'Fecha o negócio', main: true, go: () => this.act({ a: 'accept' }) },
          { art: art('walk'), label: 'Recusar', note: 'Fica tudo como está', go: () => this.act({ a: 'reject' }) },
        ],
      });
    }
    if (!this.acting) return null;

    switch (ph.k) {
      case 'roll': {
        const roll = { art: art('dice'), go: () => this.act({ a: 'roll' }) };
        if (pl.jail) {
          return this.card({
            tone: '#24474b', over: 'Fila do Na Hora', title: 'Sua senha ainda não foi chamada', tag: h('span', { class: 'tag' }, `Tentativa ${pl.jail} de 3`),
            options: [
              { ...roll, label: 'Tentar dupla', note: 'Lance os dados', main: true },
              { art: art('cash'), label: 'Despachante', note: 'Sai agora', price: FEES.bail, off: short(FEES.bail), go: () => this.act({ a: 'bail' }) },
              pl.passes > 0 && { art: art('pass'), label: 'Agendamento', note: `Você tem ${pl.passes}`, go: () => this.act({ a: 'usePass' }) },
            ],
          });
        }
        if (!pl.ticket) return null;
        const to = this.choice;
        if (this.picking) {
          return this.picker('Rodoviária Interestadual', '#46699c', to === null ? 'Toque numa casa acesa para ver o destino.' : this.tiles[to].name, to === null ? null : `${s.deeds[to].owner === null ? `Livre por ${money(this.tiles[to].price)}` : `Aluguel de ${money(s.rent[to])}`}`,
            btn(to === null ? 'Viajar' : `Viajar por ${money(FEES.ride)}`, () => to !== null && this.act({ a: 'ride', tile: to }), true, to === null || !!short(FEES.ride)),
            btn('Voltar', () => { this.picking = false; this.choice = null; this.drawAll(); }));
        }
        return this.card({
          tone: '#46699c', over: 'Rodoviária Interestadual', title: 'Lançar os dados ou embarcar?',
          options: [
            { ...roll, label: 'Lançar dados', note: 'Segue andando', main: true },
            { art: art('bus'), label: 'Embarcar', note: 'Vá para um imóvel livre ou seu', price: FEES.ride, off: short(FEES.ride), go: () => { this.picking = true; this.drawAll(); } },
          ],
        });
      }
      case 'buy': {
        const t = this.tiles[ph.tile];
        if (t.kind === 'lot') return this.works(ph.tile, 0);
        const have = this.tiles.filter((x, i) => x.kind === 'mall' && s.deeds[i].owner === this.me).length;
        return this.card({
          tone: '#6f5a9e', over: 'Shopping à venda', title: t.name, tag: h('span', { class: 'tag' }, `Você tem ${money(pl.money)}`),
          options: [
            { art: art('mall', mine), label: 'Comprar', note: `Cada visita rende ${money(Math.floor(t.rent[have] * s.boost[ph.tile]))}`, price: t.price, main: true, off: short(t.price), go: () => this.act({ a: 'buy', houses: 0 }) },
            { art: art('walk'), label: 'Não comprar', note: have ? `Você já tem ${have} de 4` : 'Quem tiver os quatro vence', go: () => this.act({ a: 'skip' }) },
          ],
        });
      }
      case 'build':
        return this.works(ph.tile, s.deeds[ph.tile].level);
      case 'takeover': {
        const t = this.tiles[ph.tile];
        const d = s.deeds[ph.tile];
        const owner = this.name(d.owner!);
        return this.card({
          tone: GROUP[t.group], over: `Você caiu no imóvel de ${owner}`, title: t.name, tag: this.who(d.owner!),
          body: [line('O aluguel já está acertado. Quer o imóvel? Dispute com ', h('b', null, owner), ' nos dados, em melhor de três. Você só paga se ganhar.')],
          options: [
            { art: art(BUILT[d.level], mine), label: 'Disputar nos dados', note: d.level ? `Vem com ${houses(d.level)}` : 'Só o terreno', price: ph.cost, main: true, off: short(ph.cost), go: () => this.act({ a: 'buy', houses: 0 }) },
            { art: art('walk'), label: 'Seguir o jogo', note: `Continua com ${owner}`, go: () => this.act({ a: 'skip' }) },
          ],
          foot: s.can.trade.length ? [btn(`Negociar com ${owner}`, () => this.startTrade())] : [],
        });
      }
      case 'host': {
        const to = this.choice;
        const next = to === null ? 0 : Math.floor((s.rent[to] / s.boost[to]) * (s.cup + Number(s.deeds[to].party)));
        const old = s.deeds.findIndex((d) => d.cups > 0);
        return this.picker(`Copa do Mundo: aluguel ${s.cup} vezes maior`, '#3f6f50', to === null ? 'Toque num imóvel seu para ser a sede.' : this.tiles[to].name, to === null ? (old < 0 ? null : `${this.tiles[old].name} deixa de ser sede.`) : `Aluguel vai de ${money(s.rent[to])} para ${money(next)}`,
          btn(to === null ? 'Sediar' : `Sediar por ${money(FEES.host)}`, () => to !== null && this.act({ a: 'host', tile: to }), true, to === null || !!short(FEES.host)),
          btn('Agora não', () => this.act({ a: 'skip' })));
      }
      case 'pick': {
        const to = this.choice;
        const d = to === null ? null : s.deeds[to];
        const of = d && d.owner !== this.me ? `De ${this.name(d.owner!)}. ` : '';
        const [over, tone, ask, info, go] = {
          quake: ['Terremoto', '#7a5a2c', 'Toque num terreno adversário para derrubar', () => `${of}Perde ${d!.level ? `${houses(d!.level)} e ` : ''}o terreno, que volta à venda.`, 'Derrubar'],
          fire: ['Incêndio', '#c24d18', 'Toque numa construção adversária para queimar', () => `${of}${d!.level === 4 ? 'O hotel vira 3 casas.' : d!.level > 1 ? `Fica com ${houses(d!.level - 1)}.` : 'Fica só o terreno.'}`, 'Pôr fogo'],
          dark: ['Apagão', '#2f3b52', 'Toque num imóvel adversário para apagar', () => `${of}Fica 3 rodadas sem cobrar ${money(s.rent[to!])}.`, 'Cortar a luz'],
          house: ['Mutirão', '#3f6f50', 'Toque num terreno seu para ganhar uma casa', () => `Passa a ter ${houses(d!.level + 1)}, de graça.`, 'Construir'],
          party: ['Arraiá', '#a8327a', 'Toque num terreno seu para receber a festa', () => `Aluguel vai de ${money(s.rent[to!])} para ${money((s.rent[to!] / s.boost[to!]) * (s.boost[to!] + 1))}.`, 'Fazer a festa'],
        }[ph.card] as [string, string, string, () => string, string];
        return this.picker(over, tone, to === null ? ask : this.tiles[to].name, to === null ? null : info(),
          btn(go, () => to !== null && this.act({ a: 'pick', tile: to }), true, to === null),
          btn('Deixar para lá', () => this.act({ a: 'skip' })));
      }
      case 'blame':
        return this.card({
          tone: '#24474b', over: 'Denúncia anônima', title: 'Quem vai para a fila do Na Hora?',
          options: s.can.blame.map((o) => ({ art: this.chip(o), label: this.name(o), note: `Tem ${money(s.players[o].money)}`, go: () => this.act({ a: 'blame', to: o }) })),
          foot: [btn('Ninguém', () => this.act({ a: 'skip' }))],
        });
      case 'bet': {
        const go = (even: boolean) => () => this.act({ a: 'bet', even });
        return this.card({
          tone: LUCK.goodDeep, over: 'Bolão da firma', title: 'Par ou ímpar?', tag: h('span', { class: 'tag' }, `Valendo ${money(FEES.stake)}`),
          body: [line('A soma dos dois dados decide. Acertou, ganha ', h('b', null, money(FEES.stake)), '; errou, paga ', h('b', null, money(FEES.stake)), '.')],
          options: [
            { art: art('dice'), label: 'Par', note: '2, 4, 6, 8, 10 ou 12', main: true, go: go(true) },
            { art: art('dice'), label: 'Ímpar', note: '3, 5, 7, 9 ou 11', main: true, go: go(false) },
          ],
          foot: [btn('Não apostar', () => this.act({ a: 'skip' }))],
        });
      }
      case 'debt': {
        const miss = ph.amount - pl.money;
        if (miss > 0) {
          const n = this.selling.length;
          const sum = this.selling.reduce((v, i) => v + this.sale(i), 0);
          const debt = `Você deve ${money(ph.amount)} ${ph.to === null ? 'ao banco' : `a ${this.name(ph.to)}`} e faltam ${money(miss)}`;
          return this.picker(debt, '#98402c', n ? `${n} ${n > 1 ? 'imóveis' : 'imóvel'} por ${money(sum)}` : 'Toque nos imóveis que quer vender',
            !n ? null : sum < miss ? `Ainda faltam ${money(miss - sum)}. Escolha mais.` : sum > miss ? `Paga a dívida e sobram ${money(sum - miss)}.` : 'Paga a dívida.',
            btn('Vender e pagar', () => this.act({ a: 'sell', tiles: this.selling }), true, sum < miss),
            btn('Desistir', () => this.resign()));
        }
        return this.card({
          tone: '#98402c', over: ph.to === null ? 'Dívida com o banco' : 'Dívida de aluguel', title: `Você deve ${money(ph.amount)}`, tag: ph.to !== null && this.who(ph.to),
          body: [line('Você já tem o valor.')],
          options: [{ art: art('cash'), label: 'Pagar', note: 'Quita a dívida', price: ph.amount, main: true, go: () => this.act({ a: 'pay' }) }],
          foot: [btn('Desistir', () => this.resign())],
        });
      }
      default:
        return null;
    }
  }

  /** Faixa translúcida para escolher uma casa no próprio tabuleiro. */
  private picker(over: string, tone: string, title: string, info: string | null, ...buttons: Node[]) {
    return h('article', { class: 'picker', style: `--g:${tone}` },
      h('div', { class: 'what' }, h('small', null, over), h('h2', null, title), info !== null && h('p', null, info)),
      h('div', { class: 'row' }, buttons));
  }

  /** Setas do teclado percorrem as casas acesas. */
  private step(dir: number) {
    const list = this.options();
    if (!list.length || this.state!.phase.k === 'debt') return false;
    const at = this.choice === null ? (dir > 0 ? -1 : list.length) : list.indexOf(this.choice);
    this.pick(list[(at + dir + list.length) % list.length]);
    return true;
  }

  private resign() {
    const d = dialog('Desistir da partida?', h('p', null, 'Você sai do jogo. Seus imóveis são vendidos ao banco e a dívida é paga com o dinheiro.'),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => { d.close(); this.act({ a: 'resign' }); } }, 'Desistir'), h('button', { onclick: () => d.close() }, 'Continuar')));
  }

  private open(panel: Panel) {
    this.panel = panel;
    if (panel) this.feed.hidden = true;
    this.drawSide();
    // Abrir uma ficha segura o lançamento automático; fechar retoma.
    if (this.hands && this.state?.phase.k === 'roll') this.drawBar();
  }

  /** Destaque no tabuleiro: imóveis do jogador aberto ou as casas a escolher. */
  private mark() {
    const s = this.state;
    const p = this.panel;
    const options = this.options();
    if (s && p?.k === 'folio') this.world.mark(this.owned(p.p), PLAYER[p.p], true);
    else this.world.mark(options.length ? options : null, '#f0c04a', true, this.selling);
    this.drawPrices();
    this.world.highlight(p?.k === 'tile' ? p.tile : options.length ? this.choice : null);
    this.cards.forEach((c, i) => c.el.setAttribute('aria-pressed', String(p?.k === 'folio' && p.p === i)));
  }

  private drawSide() {
    const p = this.panel;
    const s = this.state;
    this.mark();
    this.el.classList.toggle('open', !!p);
    if (!p || !s) return this.side.replaceChildren();
    // A proposta em edição só é refeita por ela mesma, para não perder o que foi digitado.
    if (p.k === 'trade') return;
    this.side.replaceChildren(p.k === 'tile' ? this.deed(p.tile) : this.folio(p.p));
  }

  private frame(title: string, sub: string, color: string | null, ...body: (Node | string | false)[]) {
    return h('article', { class: 'sheet deed' },
      h('header', { class: color ? 'tinted' : null, style: color ? `--g:${color}` : null }, h('div', null, h('h2', null, title), sub && h('small', null, sub)), iconButton('close', 'Fechar', () => this.open(null))),
      ...body.filter((x): x is Node | string => !!x));
  }

  private deed(i: number) {
    const s = this.state!;
    const t = this.tiles[i];
    const d = s.deeds[i];
    const lot = t.kind === 'lot';
    const labels = lot ? ['Terreno', '1 casa', '2 casas', '3 casas', 'Hotel'] : ['1 shopping', '2 shoppings', '3 shoppings', '4 shoppings'];
    const count = this.tiles.filter((x, k) => x.kind === 'mall' && s.deeds[k].owner === d.owner).length;
    const now = d.owner === null ? -1 : lot ? d.level : count - 1;
    const times = now < 0 ? s.boost[i] : s.rent[i] / t.rent[now];
    const reasons = [d.party && 'festa', d.cups > 0 && `${d.cups}ª Copa`, times > s.boost[i] && 'grupo completo'].filter((x): x is string => !!x);
    return this.frame(t.name, t.sub, lot ? GROUP[t.group] : '#6f5a9e',
      h('p', { class: 'owner' }, d.owner === null ? `À venda por ${money(t.price)}` : h('span', { style: `--c:${PLAYER[d.owner]}` }, h('i', { class: 'dot' }), this.name(d.owner))),
      times > 1 && h('p', { class: 'boost' }, `Aluguel ${times} vezes maior: ${list(reasons)}.`),
      h('table', null, h('tbody', null, labels.map((l, k) => h('tr', { class: k === now ? 'now' : null }, h('th', { scope: 'row' }, l), h('td', null, money(Math.floor(t.rent[k] * times))))))),
      h('p', { class: 'fine' }, lot ? `Cada construção custa ${money(t.build)}. ${d.owner !== null && d.level < 4 ? `Quem pagar aluguel pode disputá-lo nos dados por ${money(s.value[i] * 2)}.` : 'Terreno com hotel não pode ser disputado.'}` : 'Shoppings não podem ser disputados. Quem tiver os quatro vence.'));
  }

  private folio(p: number) {
    const s = this.state!;
    const own = this.owned(p);
    const what = (i: number) => {
      const d = s.deeds[i];
      return d.level === 4 ? 'hotel' : d.level ? `${d.level} ${d.level > 1 ? 'casas' : 'casa'}` : '';
    };
    return this.frame(this.name(p), s.players[p].out ? 'Fora do jogo' : `Patrimônio de ${money(s.net[p])}`, null,
      own.length
        ? h('ul', { class: 'owned' }, own.map((i) => h('li', null, h('button', { type: 'button', onclick: () => this.open({ k: 'tile', tile: i }) },
            h('i', { style: `background:${color(this.tiles[i])}` }), h('span', null, this.tiles[i].name, what(i) && h('small', null, what(i))), h('b', null, money(s.rent[i]))))))
        : h('p', null, 'Nenhuma propriedade ainda.'),
      own.length > 0 && h('p', { class: 'fine' }, 'O valor à direita é o aluguel atual.'));
  }

  // ---- negócios ----

  /** Só se negocia o imóvel em que se acabou de cair, com o dono dele. */
  private startTrade() {
    const s = this.state!;
    const [tile] = s.can.trade;
    const to = s.deeds[tile]?.owner;
    if (to === undefined || to === null) return;
    this.stay();
    this.feed.hidden = true;
    this.panel = { k: 'trade', draft: { from: this.me, to, give: [], take: [tile], cash: 0 } };
    this.drawTrade();
  }

  private drawTrade() {
    if (this.panel?.k !== 'trade') return;
    const s = this.state!;
    const d = this.panel.draft;
    const [tile] = d.take;
    this.mark();
    this.el.classList.add('open');
    const level = (i: number) => s.deeds[i].level > 0 && h('small', null, s.deeds[i].level === 4 ? 'com hotel' : `com ${houses(s.deeds[i].level)}`);
    const goods = (i: number) => [h('i', { style: `background:${color(this.tiles[i])}` }), h('span', null, this.tiles[i].name, level(i)), h('b', null, money(s.value[i]))];
    const own = this.owned(this.me);
    const cash = h('input', { type: 'number', min: 0, step: 10, inputmode: 'numeric', placeholder: '0', 'aria-label': 'Valor em dinheiro' });
    const dir = h('select', { 'aria-label': 'Quem paga' }, h('option', { value: 1 }, 'Eu pago'), h('option', { value: -1 }, 'Eu recebo'));
    const keep = () => (d.cash = Math.max(0, Math.floor(Number(cash.value) || 0)) * Number(dir.value));
    this.side.replaceChildren(this.frame(`Negociar com ${this.name(d.to)}`, s.tradesLeft === 1 ? 'Última proposta deste turno' : `Restam ${s.tradesLeft} propostas neste turno`, null,
      h('h3', null, 'Você recebe'), h('ul', { class: 'owned' }, h('li', null, h('label', null, ...goods(tile)))),
      h('h3', null, 'Dinheiro'), h('div', { class: 'row' }, dir, cash),
      own.length > 0 && h('h3', null, 'Você dá em troca'),
      own.length > 0 && h('ul', { class: 'owned pick' }, own.map((i) => {
        const box = h('input', { type: 'checkbox', onchange: () => (box.checked ? d.give.push(i) : d.give.splice(d.give.indexOf(i), 1)) });
        return h('li', null, h('label', null, box, ...goods(i)));
      })),
      h('button', { type: 'button', class: 'main', onclick: () => {
        keep();
        if (!d.give.length && d.cash <= 0) return toast('Ofereça dinheiro ou um imóvel seu.');
        this.act({ a: 'offer', to: d.to, give: d.give, take: d.take, cash: d.cash });
      } }, 'Enviar proposta')));
  }

  /** Quem continua na mesa para outra partida. */
  private get staying() {
    return this.room.seats.filter((s) => s.online && !s.gone).length;
  }

  private after(): Node[] {
    if (this.me < 0 || this.me !== this.room.host) return [];
    return [this.button('Voltar ao lobby', () => this.send({ t: 'again' }), true)];
  }

  private drawNext() {
    if (!this.next?.isConnected) return;
    const boss = this.me >= 0 && this.me === this.room.host;
    const solo = this.room.code === 'TREINO';
    const free = MAX_SEATS - this.staying;
    this.next.replaceChildren(
      h('p', null, solo ? 'Volte ao lobby para montar outra partida.'
        : !boss ? `${this.room.seats[this.room.host]?.name ?? 'O host'} vai abrir o lobby para uma nova partida nesta mesma sala. Você vai junto.`
          : `Volte ao lobby para criar uma nova partida nesta mesma sala. ${free > 0 ? `Há ${free} ${free > 1 ? 'lugares livres' : 'lugar livre'} para chamar mais gente.` : 'A mesa está completa.'}`),
      h('div', { class: 'row' }, ...this.after(), this.button('Sair', () => this.send({ t: 'leave' }))));
  }

  private result(winner: number) {
    const s = this.state!;
    this.next = h('footer', { class: 'next' });
    const order = s.players.map((_, i) => i).sort((a, b) => Number(b === winner) - Number(a === winner) || s.net[b] - s.net[a]);
    // Sem fechar: a partida acabou, e daqui se vai ao lobby ou embora.
    dialog(`${this.name(winner)} venceu`,
      this.why ? h('p', null, WHY[this.why]) : '',
      h('ol', { class: 'final' }, order.map((p) => h('li', { style: `--c:${PLAYER[p]}` }, this.chip(p), h('b', null, this.name(p)), h('span', null, s.players[p].out ? 'Fora do jogo' : money(s.net[p]))))),
      h('p', { class: 'fine' }, 'Patrimônio: dinheiro, terrenos e construções.'), this.next).dataset.fixed = '';
    this.drawNext();
  }
}
