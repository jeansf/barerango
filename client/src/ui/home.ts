import type { RoomInfo, RoomSummary, Options, ClientMsg } from '../../../shared/types.ts';
import { CHOICES, MAX_SEATS } from '../../../shared/types.ts';
import { store } from '../store.ts';
import { GROUP, MALL, money, PIECE, PLAYER } from '../theme.ts';
import { Carousel, Lineup } from '../world/cast.ts';
import { art } from './art.ts';
import { h, icon, list, toast } from './dom.ts';
import { showRules } from './rules.ts';
import { portrait } from './thumbs.ts';

export interface HomeActions {
  create(name: string): void;
  join(code: string, name: string, watch: boolean, pawn?: number): void;
  solo(name: string): void;
  resume: { code: string; go(): void } | null;
}

/** Grade de peões. `owner` devolve de quem é o peão, quando não dá para escolhê-lo. */
function pawnGrid(mine: number, seat: number, note: (k: number) => string, owner: (k: number) => { seat: number } | null, pick: (k: number) => void) {
  return h('fieldset', { class: 'pawns' }, h('legend', null, 'Escolha seu peão'),
    PIECE.map((name, k) => {
      const taken = k === mine ? null : owner(k);
      const color = taken ? taken.seat : seat;
      return h('button', { type: 'button', class: 'pawn', 'data-key': `peao${k}`, disabled: !!taken, 'aria-pressed': String(k === mine), style: `--c:${PLAYER[color]}`, onclick: () => pick(k) },
        portrait(k, color), h('b', null, name), h('small', null, k === mine ? 'Seu peão' : note(k)));
    }));
}

/** O nome do jogo escrito em lotes do tabuleiro, cada letra com a faixa de um bairro. */
const sign = (title = 'Barerangô', line = 'Edição Brasília') => h('header', { class: 'sign' },
  h('h1', { 'aria-label': title }, [...title].map((x, k) => h('span', { 'aria-hidden': 'true', style: `--g:${[...GROUP, MALL][k % 9]};--k:${k}` }, x))),
  h('p', null, line));

const ring = new Carousel();

/** Mesa giratória para escolher o peão. `taken` diz quais já têm dono; `seat` dá a cor da base. */
function chooser(first: number, pick: (k: number) => void) {
  let mine = first;
  let seat = 0;
  let taken: number[] = [];
  const name = h('b', { role: 'status' });
  const move = (dir: number) => {
    let k = mine;
    do k = (k + dir + PIECE.length) % PIECE.length; while (taken.includes(k) && k !== mine);
    pick(k);
    el.set(k, seat, taken);
  };
  const stage = h('div', { class: 'ring', onclick: (e: MouseEvent) => {
    const r = stage.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    if (Math.abs(x) > 0.12) move(Math.sign(x));
  } }, ring.el);
  const arrow = (dir: number, label: string, d: string) => h('button', { type: 'button', class: 'turner', 'aria-label': label, onclick: () => move(dir) }, icon(d) as never);
  const node = h('div', { class: 'chooser' }, stage, h('div', { class: 'pick-row' }, arrow(-1, 'Peão anterior', 'left'), h('p', null, h('small', null, 'Seu peão'), name), arrow(1, 'Próximo peão', 'right')));
  const el = {
    node,
    set(k: number, s: number, t: number[], now = false) {
      [mine, seat, taken] = [k, s, t];
      name.textContent = PIECE[k];
      ring.turn(k, s, now);
    },
  };
  el.set(first, 0, [], true);
  return el;
}

export function home(act: HomeActions, code: string) {
  const name = h('input', { id: 'nome', maxlength: 16, autocomplete: 'nickname', placeholder: 'Como quer ser chamado', value: store.get('nome') ?? '' });
  const who = () => {
    const n = name.value.trim() || 'Convidado';
    store.set('nome', name.value.trim());
    return n;
  };
  if (code && act.resume?.code !== code && __NET__ !== 'none') return invited(act, code, name, who);

  lately.clear();
  const field = h('input', { id: 'codigo', class: 'code', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ABCD', value: code });
  const live = h('ul', { class: 'live' });
  const enter = (watch: boolean) => {
    const c = field.value.trim().toUpperCase();
    if (c.length !== 4) {
      toast('O código da sala tem 4 letras.');
      field.focus();
      return;
    }
    act.join(c, who(), watch);
  };
  const saved = Number(store.get('peao') ?? 0);
  const pawn = chooser(PIECE[saved] ? saved : 0, (k) => store.set('peao', String(k)));
  const way = (pic: Node, title: string, note: string, main: boolean, go: () => void) =>
    h('button', { class: main ? 'way main' : 'way', type: 'button', onclick: go }, pic, h('span', null, h('b', null, title), h('small', null, note)));

  const el = h(
    'main',
    { class: 'front home' },
    sign(),
    h('div', { class: 'panel' },
      pawn.node,
      h('label', { for: 'nome', class: 'sr' }, 'Seu nome'),
      name,
      __NET__ !== 'none' && act.resume && h('button', { class: 'main', type: 'button', onclick: act.resume.go }, `Voltar à sala ${act.resume.code}`),
      h('div', { class: 'ways' },
        __NET__ !== 'none' && way(art('h3', PLAYER[4]), 'Criar sala', 'Chame até 5 pessoas', !act.resume, () => act.create(who())),
        way(art('dice'), 'Treinar', 'Contra o computador', __NET__ === 'none', () => act.solo(who()))),
      __NET__ !== 'none' && [
        h('form', { class: 'join', onsubmit: (e: Event) => { e.preventDefault(); enter(false); } },
          h('label', { for: 'codigo' }, 'Já tem um código?'),
          h('div', { class: 'row' }, field, h('button', { type: 'submit' }, 'Entrar'), h('button', { type: 'button', onclick: () => enter(true) }, 'Assistir')),
        ),
        live,
      ],
      h('div', { class: 'row about' }, h('button', { class: 'plain', type: 'button', onclick: showRules }, 'Como jogar'), h('small', { class: 'version' }, __VERSION__)),
    ),
  );

  let shown = '';
  return {
    el,
    rooms(list: RoomSummary[]) {
      // A lista chega a cada poucos segundos: só mexe na página se mudou.
      const key = JSON.stringify(list);
      if (key === shown) return;
      shown = key;
      live.replaceChildren(
        ...list.map((r) =>
          h('li', { class: r.playing ? 'on' : null },
            h('span', null, h('b', null, r.players.join(', ')),
              h('small', null, h('i', { class: 'dots', 'aria-hidden': 'true' }, PLAYER.map((c, k) => h('i', { style: k < r.players.length ? `background:${c}` : null }))),
                r.playing ? `Rodada ${r.round}` : `Esperando, ${r.players.length} de ${MAX_SEATS}`)),
            h('button', { type: 'button', onclick: () => act.join(r.code, who(), r.playing) }, r.playing ? 'Assistir' : 'Entrar'),
          ),
        ),
      );
    },
  };
}

/** Quem abre o link da sala: nome, peão e entrar. */
function invited(act: HomeActions, code: string, name: HTMLInputElement, who: () => string) {
  const saved = store.get('peao');
  let want = saved === null ? -1 : Number(saved);
  let room: RoomSummary | null = null;
  let known = false;
  const grid = h('div', { class: 'slot' });
  let hero: ReturnType<typeof chooser> | null = null;
  const about = h('p', { class: 'lead', role: 'status' });
  const go = h('button', { class: 'main', type: 'submit' }, 'Entrar na partida');
  const watch = h('button', { type: 'button', onclick: () => act.join(code, who(), true) }, 'Só assistir');

  const draw = () => {
    const full = !!room && (room.playing || room.players.length >= MAX_SEATS);
    const taken = room?.taken ?? [];
    if (want < 0 || taken.includes(want)) want = PIECE.findIndex((_, k) => !taken.includes(k));
    const seat = Math.min(MAX_SEATS - 1, room?.players.length ?? 0);
    about.textContent = !known ? 'Procurando a sala…'
      : !room ? 'Ainda não achei esta sala. O host precisa estar com a página aberta.'
        : room.playing ? `A partida de ${names(room.players)} já começou. Dá para assistir.`
          : full ? `A sala de ${names(room.players)} está cheia. Dá para assistir.`
            : `${names(room.players)} ${room.players.length > 1 ? 'esperam' : 'espera'} por você.`;
    go.disabled = full;
    const choose = (k: number) => {
      want = k;
      store.set('peao', String(k));
      draw();
    };
    hero ??= chooser(want, choose);
    hero.set(want, seat, taken);
    grid.replaceChildren(hero.node, pawnGrid(want, seat, (k) => (taken.includes(k) ? 'Já escolhido' : 'Livre'), (k) => (taken.includes(k) ? { seat } : null), choose));
  };
  draw();

  const el = h('main', { class: 'front lobby guest enter' }, sign(), grid,
    h('form', { class: 'setup', onsubmit: (e: Event) => { e.preventDefault(); act.join(code, who(), false, want); } },
      h('div', { class: 'invite' }, h('span', null, 'Você foi convidado para a sala', letters(code))),
      about,
      h('label', { for: 'nome' }, 'Seu nome'), name,
      go, watch,
      h('div', { class: 'row foot' },
        h('button', { class: 'plain', type: 'button', onclick: () => { history.replaceState(null, '', location.pathname + location.search); location.reload(); } }, 'Criar outra sala'),
        h('button', { class: 'plain', type: 'button', onclick: showRules }, 'Como jogar'))));

  return {
    el,
    rooms(list: RoomSummary[]) {
      const now = list.find((r) => r.code === code) ?? null;
      const same = known && JSON.stringify(now) === JSON.stringify(room);
      room = now;
      known = true;
      if (!same) draw();
    },
  };
}

/** Código da sala, uma letra em cada lote. */
const letters = (code: string) => h('strong', { 'aria-label': code }, [...code].map((x) => h('i', null, x)));

const names = (list: string[]) => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} e ${list.at(-1)}`);

const LABELS: Record<keyof Options, [string, (v: number) => string]> = {
  cash: ['Dinheiro inicial', money],
  maxRounds: ['Rodadas', (v) => (v ? String(v) : 'Sem limite')],
  turnTime: ['Tempo por jogada', (v) => `${v} s`],
  trade: ['Negociar imóveis', (v) => (v ? 'Sim' : 'Não')],
  cupLeaves: ['Copa em terreno vendido', (v) => (v ? 'Sai' : 'Fica')],
};

const lineup = new Lineup();
/** Quem já apareceu na sala: só os que acabam de chegar entram com movimento. */
const lately = new Set<string>();

export function lobby(room: RoomInfo, solo: boolean, send: (m: ClientMsg) => void) {
  const boss = room.you === room.host;
  const link = `${location.origin}${location.pathname}#${room.code}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copiado. Quem abrir põe o nome, escolhe o peão e entra.');
    } catch {
      // Sem HTTPS o navegador não libera a área de transferência.
      prompt('Copie o link da sala:', link);
    }
  };
  const first = !lately.has(room.code);
  lately.add(room.code);
  // O mesmo nome no mesmo lugar é a mesma pessoa: a sala não repete nomes.
  const cast: { key: string; kind: number; seat: number; el: HTMLElement; mine: boolean }[] = [];
  const seats = Array.from({ length: MAX_SEATS }, (_, i) => {
    const s = room.seats[i];
    if (!s) {
      return h('li', { class: 'empty', style: `--k:${i}` }, h('div', { class: 'spot' }, h('i', { class: 'hole', 'aria-hidden': 'true' })),
        boss && i === room.seats.length ? h('button', { type: 'button', 'data-key': 'robo', onclick: () => send({ t: 'addBot' }) }, 'Pôr o computador') : h('span', null, 'Lugar livre'));
    }
    const tag = [i === room.you && 'você', i === room.host && !solo && 'host', s.bot && 'computador'].filter(Boolean).join(', ');
    const spot = h('div', { class: 'spot' });
    const key = `${room.code}/${s.name}`;
    cast.push({ key, kind: s.pawn, seat: i, el: spot, mine: i === room.you });
    const fresh = !lately.has(key);
    lately.add(key);
    return h('li', { class: [i === room.you && 'me', fresh && 'fresh'].filter(Boolean).join(' ') || null, style: `--c:${PLAYER[i]};--k:${first ? i : 0}` },
      spot,
      h('span', null, h('b', null, s.name), h('small', null, PIECE[s.pawn]), tag && h('em', null, tag)),
      boss && i !== room.you && h('button', { class: 'drop', type: 'button', 'aria-label': `Remover ${s.name}`, title: 'Remover', onclick: () => send({ t: 'kick', seat: i }) }, icon('close') as never),
    );
  });
  for (const k of lately) if (k.includes('/') && !cast.some((c) => c.key === k)) lately.delete(k);
  lineup.set(cast);
  const options = (Object.keys(LABELS) as (keyof Options)[])
    .map((k) => {
      const [label, show] = LABELS[k];
      return h('div', { class: 'option', role: boss ? 'radiogroup' : null, 'aria-label': boss ? label : null }, h('span', null, label),
        boss
          ? h('div', { class: 'seg' }, CHOICES[k].map((v) => h('button', { type: 'button', role: 'radio', 'data-key': `${k}${v}`, 'aria-checked': String(v === room.options[k]), onclick: () => send({ t: 'options', options: { [k]: v } }) }, show(v))))
          : h('b', null, show(room.options[k])));
    });

  const holder = (k: number) => room.seats.findIndex((s) => s.pawn === k);
  const pawns = room.you >= 0 && pawnGrid(room.seats[room.you].pawn, room.you,
    (k) => (holder(k) < 0 ? 'Livre' : room.seats[holder(k)].bot ? 'Com o computador' : `De ${room.seats[holder(k)].name}`),
    (k) => (holder(k) >= 0 && !room.seats[holder(k)].bot ? { seat: holder(k) } : null),
    (k) => { store.set('peao', String(k)); send({ t: 'pawn', pawn: k }); });

  const ready = room.seats.length >= 2;
  return h('main', { class: `front lobby${pawns ? '' : ' crowd'}${first ? ' enter' : ''}` },
    solo ? sign('Treino', 'Você contra o computador') : sign(),
    !solo && h('div', { class: 'invite' }, h('span', null, 'Código da sala', letters(room.code)), h('button', { type: 'button', 'data-key': 'link', onclick: copy }, 'Copiar link')),
    h('ul', { class: 'seats' }, seats, lineup.el),
    pawns,
    h('div', { class: 'setup' },
      options,
      boss
        ? h('button', { class: ready ? 'main start' : 'main', type: 'button', 'data-key': 'start', disabled: !ready, onclick: () => send({ t: 'start' }) }, ready ? 'Começar partida' : 'Faltam jogadores')
        : h('p', { class: 'lead wait' }, room.you < 0 ? 'Você está na plateia.' : `Esperando ${room.seats[room.host]?.name} começar`),
      h('div', { class: 'row foot' },
        room.you < 0 && room.seats.length < MAX_SEATS && h('button', { type: 'button', onclick: () => send({ t: 'sit' }) }, 'Sentar à mesa'),
        h('button', { class: 'plain', type: 'button', onclick: () => send({ t: 'leave' }) }, 'Sair'),
        h('button', { class: 'plain', type: 'button', onclick: showRules }, 'Como jogar'),
        room.watchers.length > 0 && h('small', { class: 'crowd-line' }, `Assistindo: ${list(room.watchers, 6)}`),
      ),
    ));
}
