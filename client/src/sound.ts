import gritoUrl from './grito.mp3?url';
import musicaUrl from './musica.mp3?url';
import { store } from './store.ts';

/** Lê um arquivo do pacote; na versão de arquivo único ele vem embutido como `data:`. */
export async function bytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)).buffer;
  return (await fetch(url)).arrayBuffer();
}

/** A música tem 32 compassos, com uma sobra de cada lado para o laço fechar sem depender do leitor de MP3. */
const LOOP = { from: 0.075, length: 640 / 9 };
/** A gravação é forte: no volume cheio ela ainda fica atrás dos efeitos. */
const MUSIC_TOP = 0.42;

export type Channel = 'musica' | 'efeitos';
const saved = (k: Channel, normal: number) => {
  const v = Number(store.get(`volume-${k}`) ?? NaN);
  return v >= 0 && v <= 1 ? v : normal;
};
const level: Record<Channel, number> = { musica: saved('musica', 0.5), efeitos: saved('efeitos', 0.8) };
let muted = store.get('mudo') === '1';

/** Efeitos sintetizados na hora; a abertura e a música são gravadas. */
let ctx: AudioContext | null = null;
let bus: Record<Channel, GainNode> | null = null;
let shout: Promise<AudioBuffer> | null = null;
let song: Promise<AudioBuffer> | null = null;
let playing: { src: AudioBufferSourceNode; fade: GainNode } | null = null;
/** A partida pede música; `after` é o instante em que ela pode entrar, em ms do relógio da página. */
let wanted = false;
let after = 0;

export const isMuted = () => muted;
export const volume = (k: Channel) => level[k];

function mix() {
  if (!ctx || !bus) return;
  // A curva quadrática deixa o controle mais natural ao ouvido.
  const out = { musica: document.hidden ? 0 : level.musica ** 2 * MUSIC_TOP, efeitos: level.efeitos ** 2 * 1.5 };
  for (const k of ['musica', 'efeitos'] as const) bus[k].gain.setTargetAtTime(muted ? 0 : out[k], ctx.currentTime, 0.05);
}

export function setVolume(k: Channel, v: number) {
  level[k] = v;
  store.set(`volume-${k}`, String(v));
  mix();
  void band();
}

export function setMuted(on: boolean) {
  muted = on;
  store.set('mudo', on ? '1' : '0');
  mix();
  void band();
}

/** Liga ou desliga a música da partida. `delay`: segundos de espera, para não competir com a abertura. */
export function music(on: boolean, delay = 0) {
  wanted = on;
  after = performance.now() + delay * 1000;
  if (on && playing && ctx && delay) {
    const g = playing.fade.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setTargetAtTime(0, ctx.currentTime, 0.2);
    g.setTargetAtTime(1, ctx.currentTime + delay, 1.2);
  }
  void band();
}

async function band() {
  if (!ctx || !bus) return;
  if (!wanted) {
    if (!playing) return;
    const { src, fade } = playing;
    playing = null;
    fade.gain.cancelScheduledValues(ctx.currentTime);
    fade.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    src.stop(ctx.currentTime + 2.5);
    return;
  }
  // Só baixa a música quando ela vai ser ouvida.
  if (playing || muted || !level.musica) return;
  song ??= bytes(musicaUrl).then((b) => ctx!.decodeAudioData(b));
  const buffer = await song.catch(() => null);
  if (!buffer) song = null;
  if (!buffer || !wanted || playing) return;
  const src = ctx.createBufferSource();
  const fade = ctx.createGain();
  src.buffer = buffer;
  src.loop = true;
  src.loopStart = LOOP.from;
  src.loopEnd = LOOP.from + LOOP.length;
  const at = ctx.currentTime + Math.max(0, after - performance.now()) / 1000;
  fade.gain.setValueAtTime(0, ctx.currentTime);
  fade.gain.setTargetAtTime(1, at, 1.2);
  src.connect(fade).connect(bus.musica);
  src.start(at, LOOP.from);
  playing = { src, fade };
}

document.addEventListener('visibilitychange', mix);
// O navegador só libera áudio depois de um gesto.
addEventListener('pointerdown', () => {
  if (!ctx) {
    ctx = new AudioContext();
    const make = () => {
      const g = ctx!.createGain();
      g.gain.value = 0;
      g.connect(ctx!.destination);
      return g;
    };
    bus = { musica: make(), efeitos: make() };
    mix();
    shout = bytes(gritoUrl).then((b) => ctx!.decodeAudioData(b));
    shout.catch(() => {});
    void band();
  }
  if (ctx.state === 'suspended') void ctx.resume();
});

function tone(freq: number, at: number, len: number, vol: number, type: OscillatorType = 'sine', slide = 1) {
  if (!ctx || !bus || muted) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(freq * slide, t + len);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(bus.efeitos);
  o.start(t);
  o.stop(t + len);
}

/** Abertura da partida. Devolve false se não der para tocar. */
export async function shoutOut() {
  if (!ctx || !bus || muted || !shout) return false;
  try {
    const src = ctx.createBufferSource();
    src.buffer = await shout;
    src.connect(bus.efeitos);
    src.start();
    return true;
  } catch {
    return false;
  }
}

/** Chiado filtrado: a torcida e o estouro dos fogos. */
let hiss: AudioBuffer | null = null;
function noise(freq: number, at: number, rise: number, len: number, vol: number) {
  if (!ctx || !bus || muted) return;
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = hiss;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + rise);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(f).connect(g).connect(bus.efeitos);
  src.start(t);
  src.stop(t + len);
}

export const sfx = {
  crowd: () => [700, 1300].forEach((f) => noise(f, 0, 0.7, 3.8, 0.14)),
  rocket: () => tone(420, 0, 0.45, 0.025, 'sine', 3.4),
  burst: () => {
    tone(95, 0, 0.35, 0.16, 'triangle', 0.4);
    noise(2600, 0.02, 0.01, 0.55, 0.07);
  },
  knock: () => tone(190 + Math.random() * 90, 0, 0.07, 0.2, 'triangle', 0.5),
  step: () => tone(520, 0, 0.05, 0.06, 'triangle', 0.8),
  gain: () => [660, 880, 1175].forEach((f, i) => tone(f, i * 0.07, 0.18, 0.08)),
  loss: () => [392, 311].forEach((f, i) => tone(f, i * 0.11, 0.22, 0.09, 'triangle')),
  build: () => [0, 0.12, 0.24].forEach((t) => tone(240, t, 0.08, 0.14, 'square', 0.6)),
  turn: () => [587, 784].forEach((f, i) => tone(f, i * 0.1, 0.25, 0.1)),
  card: () => tone(900, 0, 0.12, 0.05, 'sawtooth', 0.3),
  good: () => [784, 988, 1319, 1568].forEach((f, i) => tone(f, i * 0.08, 0.3, 0.07)),
  bad: () => [330, 294, 262, 196].forEach((f, i) => tone(f, i * 0.14, 0.26, 0.09, 'triangle')),
  duel: () => [392, 392, 587].forEach((f, i) => tone(f, i * 0.13, 0.2, 0.09, 'triangle')),
  horn: () => [0, 0.22].forEach((t) => [311, 392].forEach((f) => tone(f, t, 0.16, 0.05, 'square'))),
  quake: () => Array.from({ length: 11 }, (_, i) => tone(46 + Math.random() * 34, i * 0.13, 0.2, 0.26 * (1 - i / 13), 'triangle', 0.7)),
  fire: () => Array.from({ length: 16 }, () => tone(700 + Math.random() * 1500, Math.random() * 1.7, 0.03, 0.05, 'square', 0.4)),
  off: () => tone(420, 0, 0.6, 0.1, 'sawtooth', 0.12),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.4, 0.1)),
};
