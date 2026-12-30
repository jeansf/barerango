import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/types.ts';
import { RuleError } from '../shared/engine.ts';
import { cleanName, Room, type Client } from '../shared/room.ts';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, process.env.DIST ?? 'dist');
const MAX_ROOMS = 500;
/** Sala sem ninguém conectado some depois deste tempo. */
const EMPTY_MS = 5 * 60_000;
// Sem letras que se confundem ao ditar o código.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export async function serve(port: number, { speed = 1, host }: { speed?: number; host?: string } = {}) {
  const module = await WebAssembly.compile(await readFile(join(ROOT, 'shared/engine.wasm')));
  const rooms = new Map<string, Room>();

  const http = createServer(async (req, res) => {
    try {
      const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
      let file = join(DIST, path);
      if (file !== DIST && !file.startsWith(DIST + '/')) throw new Error('fora da pasta');
      if (path === '/' || !(await stat(file)).isFile()) file = join(DIST, 'index.html');
      const { size } = await stat(file);
      res.writeHead(200, {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'content-length': size,
        'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Não encontrado');
    }
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 4096 });

  // Falha ao abrir a porta é tratada em `http`, mais abaixo.
  wss.on('error', () => {});
  wss.on('connection', (ws: WebSocket) => {
    let room: Room | null = null;
    let alive = true;
    let budget = 30;
    const client: Client = {
      name: '',
      token: '',
      send(msg: ServerMsg) {
        if (msg.t === 'left') room = null;
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
      },
    };
    const beat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 15_000);
    const refill = setInterval(() => (budget = Math.min(30, budget + 10)), 1000);
    ws.on('pong', () => (alive = true));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearInterval(beat);
      clearInterval(refill);
      room?.leave(client, false);
    });

    const enter = (msg: { name: string; token: string }, target: Room, watch: boolean, pawn?: number) => {
      if (room) room.leave(client, true);
      room = null;
      client.name = cleanName(msg.name);
      client.token = String(msg.token ?? '').slice(0, 64);
      if (client.token.length < 16) throw new RuleError('Identificação inválida. Recarregue a página.');
      const refused = target.join(client, watch, pawn);
      if (refused) throw new RuleError(refused);
      room = target;
    };

    ws.on('message', (data) => {
      if (--budget < 0) return;
      let msg: ClientMsg;
      try {
        msg = JSON.parse(String(data));
        if (typeof msg !== 'object' || msg === null) return;
      } catch {
        return;
      }
      try {
        switch (msg.t) {
          case 'list': {
            const list = [...rooms.values()].filter((r) => r.emptySince === Infinity).slice(0, 30);
            client.send({ t: 'rooms', rooms: list.map((r) => r.summary()) });
            break;
          }
          case 'create': {
            if (rooms.size >= MAX_ROOMS) throw new RuleError('Servidor cheio. Tente daqui a pouco.');
            let code: string;
            do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
            while (rooms.has(code));
            const made = new Room(code, module, { speed });
            enter(msg, made, false);
            rooms.set(code, made);
            break;
          }
          case 'join': {
            const target = rooms.get(String(msg.code ?? '').trim().toUpperCase());
            if (!target) {
              client.send({ t: 'left', reason: 'Sala não encontrada. Confira o código.' });
              break;
            }
            enter(msg, target, msg.watch === true, msg.pawn);
            break;
          }
          case 'leave':
            room?.leave(client, true);
            client.send({ t: 'left' });
            break;
          default:
            room?.handle(client, msg);
        }
      } catch (err) {
        if (err instanceof RuleError) return client.send({ t: 'error', text: err.message });
        console.error('erro ao tratar mensagem', err);
        client.send({ t: 'error', text: 'Algo deu errado no servidor.' });
      }
    });
  });

  const sweep = setInterval(() => {
    for (const [code, r] of rooms) {
      if (Date.now() - r.emptySince > EMPTY_MS) {
        r.close();
        rooms.delete(code);
      }
    }
  }, 30_000);

  await new Promise<void>((ok, fail) => http.once('error', fail).listen(port, host, ok));
  return {
    port: (http.address() as AddressInfo).port,
    close() {
      clearInterval(sweep);
      for (const r of rooms.values()) r.close();
      for (const c of wss.clients) c.terminate();
      http.close();
    },
  };
}

if (import.meta.main) {
  const wanted = Number(process.env.PORT ?? 8080);
  try {
    const { port } = await serve(wanted, { host: process.env.HOST });
    console.log(`Barerangô em http://${process.env.HOST ?? 'localhost'}:${port}`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
    console.error(`A porta ${wanted} já está em uso. Escolha outra: PORT=8090 npm start`);
    process.exit(1);
  }
}
