import { total } from '../shared/pace.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { FEES } from '../client/src/theme.ts';
import type { ClientMsg, ServerMsg } from '../shared/types.ts';
import { serve } from './index.ts';

type Of<T extends ServerMsg['t']> = Extract<ServerMsg, { t: T }>;

/** Cliente de teste que guarda tudo o que recebe. */
async function connect(port: number) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const log: ServerMsg[] = [];
  const wake = new Set<() => void>();
  ws.on('message', (d) => {
    log.push(JSON.parse(String(d)));
    for (const f of [...wake]) f();
  });
  await new Promise((ok) => ws.once('open', ok));
  return {
    ws,
    log,
    send: (m: ClientMsg) => ws.send(JSON.stringify(m)),
    last: <T extends ServerMsg['t']>(t: T) => log.findLast((m) => m.t === t) as Of<T> | undefined,
    async until<T extends ServerMsg['t']>(t: T, ok: (m: Of<T>) => boolean = () => true, from = 0): Promise<Of<T>> {
      const end = Date.now() + 20_000;
      for (;;) {
        const hit = log.slice(from).find((m) => m.t === t && ok(m as Of<T>));
        if (hit) return hit as Of<T>;
        if (Date.now() > end) throw new Error(`sem mensagem ${t}: ${JSON.stringify(log.at(-1))?.slice(0, 300)}`);
        await new Promise<void>((next) => {
          const f = () => { wake.delete(f); next(); };
          wake.add(f);
          setTimeout(f, 200);
        });
      }
    },
  };
}
const token = (n: number) => `token-de-teste-${n}`.padEnd(24, 'x');

test('a interface mostra as mesmas taxas que o motor cobra', () => {
  const src = readFileSync(new URL('../engine/src/board.rs', import.meta.url), 'utf8');
  const rate = (name: string) => Number(src.match(new RegExp(`const ${name}: i32 = (\\d+);`))![1]);
  assert.deepEqual(FEES, { salary: rate('SALARY'), bail: rate('BAIL'), ride: rate('FARE'), host: rate('HOSTING'), stake: rate('STAKE') });
});

test('seis jogadores e um espectador acompanham a partida até o fim', async () => {
  const srv = await serve(0, { speed: 2000 });
  try {
    const p = await Promise.all([0, 1, 2, 3, 4, 5, 6].map(() => connect(srv.port)));
    p[0].send({ t: 'create', name: 'Ana', token: token(0) });
    const { code } = (await p[0].until('room')).room;
    for (let i = 1; i < 6; i++) {
      p[i].send({ t: 'join', code, name: 'Ana', token: token(i) });
      await p[i].until('room');
    }
    // Sala cheia: o sétimo entra como espectador.
    p[6].send({ t: 'join', code: code.toLowerCase(), name: 'Plateia', token: token(6) });
    assert.equal((await p[6].until('room')).room.you, -1);
    assert.deepEqual(p[6].last('room')!.room.seats.map((s) => s.name), ['Ana', 'Ana 2', 'Ana 3', 'Ana 4', 'Ana 5', 'Ana 6']);

    await p[0].until('room', (m) => m.room.watchers.join() === 'Plateia');

    // Cada peão é de uma pessoa só.
    p[1].send({ t: 'pawn', pawn: 0 });
    assert.match((await p[1].until('error')).text, /já escolheu/);
    p[1].send({ t: 'pawn', pawn: 7 });
    await p[6].until('room', (m) => m.room.seats[1].pawn === 7);
    p[1].send({ t: 'pawn', pawn: 99 });

    const seen = p[1].log.length;
    p[1].send({ t: 'start' });
    assert.match((await p[1].until('error', undefined, seen)).text, /host da sala/);
    p[0].send({ t: 'start' });
    const first = await p[6].until('game');
    assert.equal(first.state.players.length, 6);
    assert.ok(!('rng' in first.state) && !('deck' in first.state));

    p[6].send({ t: 'act', action: { a: 'roll' } });
    assert.match((await p[6].until('error')).text, /Espectadores/);

    // Sem ninguém agir, o relógio joga por todos até o limite de rodadas.
    const end = await p[6].until('game', (m) => m.state.phase.k === 'over');
    assert.equal(end.state.round, 40);
    await p[0].until('game', (m) => m.state.phase.k === 'over');
    const games = (c: (typeof p)[0]) => c.log.filter((m) => m.t === 'game').map((m) => JSON.stringify((m as Of<'game'>).events));
    assert.deepEqual(games(p[6]), games(p[0]), 'espectador vê os mesmos lances');
    p[0].send({ t: 'again' });
    await p[6].until('room', (m) => !m.room.playing, p[6].log.length);
  } finally {
    srv.close();
  }
});

test('quem cai volta ao mesmo lugar; quem sai é substituído; entrada inválida não derruba a sala', async () => {
  const srv = await serve(0);
  try {
    const [a, b] = await Promise.all([connect(srv.port), connect(srv.port)]);
    a.send({ t: 'create', name: '  Bia  ', token: token(0) });
    const { code } = (await a.until('room')).room;
    b.send({ t: 'join', code, name: '', token: token(1) });
    await b.until('room');
    a.send({ t: 'start' });
    await b.until('game');

    b.ws.close();
    await a.until('room', (m) => m.room.seats[1]?.online === false);
    const b2 = await connect(srv.port);
    b2.send({ t: 'join', code, name: 'Outro nome', token: token(1) });
    assert.equal((await b2.until('room')).room.you, 1);
    const { state } = await b2.until('game');

    const [now, other] = state.turn === 0 ? [a, b2] : [b2, a];
    // Só quem está na vez mostra o copo aos outros, e ele não recebe o próprio aviso.
    other.send({ t: 'shake', path: [9, 9] });
    now.send({ t: 'shake', path: ['x', 1] as never });
    now.send({ t: 'shake', path: [0.5, -1] });
    assert.deepEqual((await other.until('shake')).path, [0.5, -1]);
    now.send({ t: 'shake', path: null });
    await other.until('shake', (m) => m.path === null);
    assert.equal(now.log.filter((m) => m.t === 'shake').length, 0);
    other.send({ t: 'act', action: { a: 'roll' } });
    assert.match((await other.until('error')).text, /vez/);
    now.send({ t: 'act', action: { a: 'inexistente' } as never });
    assert.match((await now.until('error')).text, /inválida/);
    now.ws.send('{{{');
    now.ws.send('null');
    now.send({ t: 'kick', seat: 1 });
    now.send({ t: 'act', action: { a: 'roll' } });
    await other.until('game', (m) => m.events.some((e) => e.e === 'dice'));

    b2.send({ t: 'leave' });
    await a.until('room', (m) => m.room.seats[1]?.bot === true);
    const c = await connect(srv.port);
    c.send({ t: 'join', code: 'ZZZZ', name: 'x', token: token(9) });
    assert.match((await c.until('left')).reason!, /não encontrada/);
    c.send({ t: 'list' });
    assert.equal((await c.until('rooms')).rooms[0].code, code);
  } finally {
    srv.close();
  }
});

test('na sala, o prazo encurta depois dos dados e volta ao cheio para quem está escolhendo', async () => {
  const srv = await serve(0);
  try {
    const [a, b] = await Promise.all([connect(srv.port), connect(srv.port)]);
    a.send({ t: 'create', name: 'Ana', token: token(0) });
    const { code } = (await a.until('room')).room;
    b.send({ t: 'join', code, name: 'Beto', token: token(1), pawn: 5 });
    assert.equal((await b.until('room')).room.seats[1].pawn, 5);
    a.send({ t: 'list' });
    assert.deepEqual((await a.until('rooms')).rooms[0].taken, [0, 5]);
    a.send({ t: 'start' });
    const first = await a.until('game');
    assert.ok(first.wait > 55_000, 'lançar os dados tem o tempo cheio');
    const now = first.state.turn === 0 ? a : b;
    now.send({ t: 'act', action: { a: 'roll' } });
    const { state, wait, events } = await now.until('game', (m) => m.events.some((e) => e.e === 'dice'));
    const limit = state.phase.k === 'end' ? 1000 : ['roll', 'debt'].includes(state.phase.k) ? 60_000 : 20_000;
    assert.ok(wait <= limit + total(events), `${state.phase.k}: ${wait}`);
  } finally {
    srv.close();
  }
});
