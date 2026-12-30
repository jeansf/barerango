import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import wasmUrl from '../../shared/engine.wasm?url';
import { Engine } from '../../shared/engine.ts';
import { duration } from '../../shared/pace.ts';
import type { ClientMsg, GameState, RoomInfo, ServerMsg } from '../../shared/types.ts';
import { Mesh } from './mesh.ts';
import { Remote, Solo, token, type Session } from './session.ts';
import { bytes, music, shoutOut } from './sound.ts';
import { store, tab } from './store.ts';
import { FONT } from './theme.ts';
import { home, lobby } from './ui/home.ts';
import { h, toast } from './ui/dom.ts';
import { Hud } from './ui/hud.ts';
import { World } from './world/world.ts';

const ui = document.getElementById('ui')!;

const loadModule = async () => WebAssembly.compile(await bytes(wasmUrl));

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function main() {
  // O tabuleiro é pintado em canvas: as fontes precisam estar prontas antes.
  const [module] = await Promise.all([
    loadModule(),
    ...['500', '700', '850'].map((w) => document.fonts.load(`${w} 20px ${FONT}`, 'Barerangô ç')),
  ]);
  const engine = new Engine(module);
  const tiles = engine.tiles();
  const world = new World(document.getElementById('cena') as HTMLCanvasElement, engine, tiles);

  let session: Session | null = null;
  let front: ReturnType<typeof home> | null = null;
  let room: RoomInfo | null = null;
  let hud: Hud | null = null;
  let last: GameState | null = null;
  let queue: Extract<ServerMsg, { t: 'game' }>[] = [];
  let playing = false;
  /** Passou pela sala de espera: a próxima partida que chegar está começando agora. */
  let waiting = false;
  let suggested = '';
  let poll: ReturnType<typeof setInterval> | undefined;
  const offline = h('p', { class: 'offline', hidden: true, role: 'status' }, 'Sem conexão. Tentando voltar…');
  document.body.append(offline);

  const send = (m: ClientMsg) => session?.send(m);
  const status = (text: string | null) => {
    offline.hidden = !text || !session || session instanceof Solo;
    if (text) offline.textContent = text;
  };
  const online = (): Session | null =>
    __NET__ === 'peer' ? new Mesh(module, receive, status)
      : __NET__ === 'server' ? new Remote(receive, (on) => status(on ? null : 'Sem conexão. Tentando voltar…'))
        : null;
  /** Sala do link aberto, se houver. */
  const invited = () => location.hash.slice(1, 5).toUpperCase();

  /** Em tela larga a entrada fica à esquerda: o tabuleiro se centra no espaço que sobra. */
  const aside = () => {
    if (hud) return;
    const beside = innerWidth >= 1000 && !!ui.querySelector('.front:not(.lobby)');
    world.setInset({ left: beside ? 430 + Math.min(96, Math.max(24, innerWidth * 0.05)) : 0, right: 0, top: 0, bottom: 0 });
  };
  addEventListener('resize', aside);

  function showHome() {
    music(false);
    hud?.destroy();
    hud = null;
    room = last = null;
    queue = [];
    world.stage();
    world.look('sala');
    if (!session || session instanceof Solo) {
      session?.close();
      session = online();
    }
    const saved = JSON.parse(store.get('sala') ?? 'null') as { code: string; token: string } | null;
    const name = () => store.get('nome') ?? '';
    front = home(
      {
        create: (n) => send({ t: 'create', name: n, token: token.get() }),
        join: (code, n, watch, pawn) => send({ t: 'join', code, name: n, token: token.get(), watch, pawn }),
        solo: (n) => {
          session?.close();
          offline.hidden = true;
          session = new Solo(module, n, receive);
        },
        resume: saved && {
          code: saved.code,
          go: () => {
            token.adopt(saved.token);
            send({ t: 'join', code: saved.code, name: name(), token: saved.token });
          },
        },
      },
      invited(),
    );
    ui.replaceChildren(front.el);
    aside();
    clearInterval(poll);
    if (__NET__ !== 'none') {
      const ask = () => send({ t: 'list', code: invited() || undefined });
      ask();
      poll = setInterval(ask, 5000);
    }
  }

  /** Abertura de conto, por cima da mesa já pronta. Os tempos no CSS (`.tale`) seguem o áudio. */
  function opening() {
    void shoutOut();
    music(true, 8.5);
    const sign = h('div', { class: 'tale', role: 'status' }, h('p', {}, 'Era uma vez, no coração do Cerrado…'), h('b', {}, 'Bárerárerangôôô!'));
    document.body.append(sign);
    setTimeout(() => sign.remove(), 7800);
  }

  function receive(msg: ServerMsg) {
    switch (msg.t) {
      case 'rooms':
        front?.rooms(msg.rooms);
        break;
      case 'error':
        toast(msg.text);
        break;
      case 'shake':
        // Quem ainda está vendo o lance anterior pega o copo já em movimento.
        if (hud && !playing) world.shake(msg.path);
        break;
      case 'left':
        if (msg.reason) toast(msg.reason);
        if (msg.reason?.includes('outra aba') !== true) store.remove('sala');
        if (__NET__ !== 'none') history.replaceState(null, '', location.pathname + location.search);
        showHome();
        break;
      case 'room': {
        const solo = session instanceof Solo;
        clearInterval(poll);
        front = null;
        if (room?.code === msg.room.code && room.host !== msg.room.host && msg.room.seats[msg.room.host]) {
          toast(msg.room.host === msg.room.you ? 'Agora você é o host da sala.' : `Agora ${msg.room.seats[msg.room.host].name} é o host da sala.`);
        }
        room = msg.room;
        if (!solo) {
          history.replaceState(null, '', `#${room.code}`);
          if (room.you >= 0) store.set('sala', JSON.stringify({ code: room.code, token: token.get() }));
        }
        if (room.playing) {
          if (!hud) {
            hud = new Hud(room, tiles, world, send);
            ui.replaceChildren(hud.el);
            if (waiting) opening();
            else music(true);
            waiting = false;
          } else hud.setRoom(room);
        } else {
          music(false);
          if (hud) {
            hud.destroy();
            hud = null;
            last = null;
            queue = [];
            world.stage();
            world.look('sala');
          }
          waiting = true;
          // Na primeira vez em cada sala, pede o peão da última partida, se estiver livre.
          const pawn = Number(store.get('peao') ?? -1);
          if (room.you >= 0 && suggested !== room.code + token.get()) {
            suggested = room.code + token.get();
            const owner = room.seats.find((s) => s.pawn === pawn);
            if (pawn >= 0 && (!owner || owner.bot)) send({ t: 'pawn', pawn });
          }
          // A sala é redesenhada a cada mudança: a rolagem e o foco ficam onde estavam.
          const scroll = ui.querySelector('.lobby')?.scrollTop ?? 0;
          const focus = (document.activeElement as HTMLElement | null)?.dataset.key;
          const page = lobby(room, solo, send);
          ui.replaceChildren(page);
          page.scrollTop = scroll;
          if (focus) page.querySelector<HTMLElement>(`[data-key="${focus}"]`)?.focus({ preventScroll: true });
          aside();
        }
        break;
      }
      case 'game':
        // O prazo passa a contar no relógio daqui.
        queue.push({ ...msg, wait: msg.wait ? Date.now() + msg.wait : 0 });
        if (document.hidden) world.flush();
        void pump();
        break;
    }
  }

  /** Mostra os lances um a um; se ficou para trás ou a aba está oculta, vai direto ao estado final. */
  async function pump() {
    if (playing) return;
    playing = true;
    try {
      await show();
    } finally {
      playing = false;
    }
  }

  async function show() {
    while (queue.length && hud) {
      const { events, state, wait: due } = queue.shift()!;
      const board = hud;
      // Nova partida na mesma sala, para quem não viu o lobby passar (estava sem conexão): mesa limpa.
      if (last?.phase.k === 'over' && state.phase.k !== 'over') {
        last = null;
        board.restart();
        opening();
      }
      if (last && events.length) {
        board.setBusy(true);
        const quick = () => document.hidden || queue.length > 1 || hud !== board;
        for (let i = 0; i < events.length; i++) {
          const ev = events[i];
          const text = () => board.event(ev, events[i + 1]);
          if (quick()) {
            if (ev.e !== 'card' && !(ev.e === 'out' && ev.owed)) void text();
            continue;
          }
          // Primeiro o movimento, depois a consequência no bolso.
          const after = ev.e === 'dice' || ev.e === 'move';
          if (after) await world.play(ev, last);
          const pause = ev.e === 'rent' || ev.e === 'tax' || ev.e === 'skip' || ev.e === 'salary' ? duration(ev) * 0.7 : 0;
          await Promise.all([text(), after ? null : world.play(ev, last), pause ? wait(pause) : null]);
        }
      }
      if (hud !== board) continue;
      last = state;
      world.sync(state);
      board.setBusy(false);
      board.setState(state, due);
    }
  }

  document.addEventListener('visibilitychange', () => document.hidden && world.flush());
  showHome();
  // Aba recarregada no meio da partida: volta direto para a sala.
  const saved = JSON.parse(store.get('sala') ?? 'null');
  if (__NET__ !== 'none' && saved && saved.token === tab.get('token')) {
    send({ t: 'join', code: saved.code, name: store.get('nome') ?? '', token: saved.token });
  }
}

main().catch((err) => {
  console.error(err);
  ui.replaceChildren(h('main', { class: 'sheet front' }, h('h1', null, 'Não deu para abrir'), h('p', null, 'O jogo precisa de WebGL e WebAssembly. Atualize o navegador ou ative a aceleração de vídeo.')));
});
