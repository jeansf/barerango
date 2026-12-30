import type { Action, GameState, Outcome, Tile } from './types.ts';

interface Exports {
  memory: WebAssembly.Memory;
  input(len: number): number;
  output_ptr(): number;
  output_len(): number;
  start(): number;
  resume(): number;
  act(player: number): number;
  auto(careful: number): number;
  tiles(): number;
  dice(seed: number): number;
  dice_len(): number;
}

/** Recusa prevista pelas regras, com texto pronto para mostrar ao jogador. */
export class RuleError extends Error {}

const seed = () => crypto.getRandomValues(new BigUint64Array(1))[0].toString();

/** Uma instância do motor em WebAssembly. Cada instância guarda uma partida. */
export class Engine {
  private x: Exports;

  constructor(module: WebAssembly.Module) {
    this.x = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
  }

  private write(value: unknown) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const ptr = this.x.input(bytes.length);
    new Uint8Array(this.x.memory.buffer, ptr, bytes.length).set(bytes);
  }

  private read<T>(code: number): T {
    const bytes = new Uint8Array(this.x.memory.buffer, this.x.output_ptr(), this.x.output_len());
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (code !== 0) throw new RuleError(value);
    return value;
  }

  start(players: string[], cash: number, maxRounds: number, trading: boolean, cupLeaves: boolean): Outcome {
    this.write({ players, cash, maxRounds, trading, cupLeaves, seed: seed() });
    return this.read(this.x.start());
  }

  /** Retoma a partida de um estado recebido, com sorteios novos. */
  resume(state: GameState): Outcome {
    this.write({ ...state, seed: seed() });
    return this.read(this.x.resume());
  }

  act(player: number, action: Action): Outcome {
    this.write(action);
    return this.read(this.x.act(player));
  }

  /** Joga por quem precisa agir; `careful` faz só o mínimo, sem comprar nem negociar. */
  auto(careful: boolean): Outcome {
    return this.read(this.x.auto(careful ? 1 : 0));
  }

  tiles(): Tile[] {
    return this.read(this.x.tiles());
  }

  /** `[quadros, face0, face1, (x y z qx qy qz qw) x 2 por quadro]`, a 60 qps. */
  dice(seed: number): Float32Array {
    const ptr = this.x.dice(seed);
    return new Float32Array(this.x.memory.buffer, ptr, this.x.dice_len()).slice();
  }
}
