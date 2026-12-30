import { RuleError } from '../../shared/engine.ts';
import { Room, type Client } from '../../shared/room.ts';
import type { ClientMsg, ServerMsg } from '../../shared/types.ts';
import { store, tab } from './store.ts';

export interface Session {
  send(msg: ClientMsg): void;
  close(): void;
}

type Listener = (msg: ServerMsg) => void;

function makeToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

let current: string | null = null;

/** Identifica o lugar na sala. Por aba, para que dê para testar com várias abas abertas. */
export const token = {
  get: () => {
    current ??= tab.get('token') ?? makeToken();
    tab.set('token', current);
    return current;
  },
  /** Retoma o lugar de uma aba que foi fechada. */
  adopt: (t: string) => tab.set('token', (current = t)),
};

/** Conexão com o servidor; se cair, volta sozinha para a mesma sala. */
export class Remote implements Session {
  private ws: WebSocket | null = null;
  private pending: ClientMsg[] = [];
  private rejoin: ClientMsg | null = null;
  private closed = false;
  private tries = 0;
  private listen: Listener;
  private onStatus: (online: boolean) => void;

  constructor(listen: Listener, onStatus: (online: boolean) => void) {
    this.listen = listen;
    this.onStatus = onStatus;
    this.open();
  }

  private open() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      this.onStatus(true);
      if (this.rejoin) ws.send(JSON.stringify(this.rejoin));
      for (const m of this.pending.splice(0)) ws.send(JSON.stringify(m));
    };
    ws.onmessage = (e) => {
      const msg: ServerMsg = JSON.parse(e.data);
      if (msg.t === 'room') {
        const { code, you } = msg.room;
        this.rejoin = { t: 'join', code, name: store.get('nome') ?? '', token: token.get(), watch: you < 0 };
      } else if (msg.t === 'left') this.rejoin = null;
      this.listen(msg);
    };
    ws.onclose = () => {
      if (this.closed) return;
      this.onStatus(false);
      setTimeout(() => !this.closed && this.open(), Math.min(8000, 500 * 2 ** this.tries++));
    };
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    // Jogada feita sem conexão não é guardada: o estado pode ter mudado até a volta.
    else if (msg.t === 'create' || msg.t === 'join' || msg.t === 'list') {
      this.pending = this.pending.filter((m) => m.t !== msg.t);
      this.pending.push(msg);
    }
  }

  close() {
    this.closed = true;
    this.ws?.close();
  }
}

/** Treino no próprio navegador: a mesma sala do servidor, sem rede. */
export class Solo implements Session {
  private room: Room;
  private client: Client;

  constructor(module: WebAssembly.Module, name: string, listen: Listener) {
    this.room = new Room('TREINO', module);
    // Cópia por JSON, como na rede, para que a interface nunca divida objetos com a sala.
    this.client = { name, token: token.get(), send: (m) => queueMicrotask(() => listen(JSON.parse(JSON.stringify(m)))) };
    this.room.join(this.client, false);
    for (let i = 0; i < 3; i++) this.send({ t: 'addBot' });
  }

  send(msg: ClientMsg) {
    if (msg.t === 'leave') {
      this.room.close();
      this.client.send({ t: 'left' });
      return;
    }
    try {
      this.room.handle(this.client, msg);
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
      this.client.send({ t: 'error', text: err.message });
    }
  }

  close() {
    this.room.close();
  }
}
