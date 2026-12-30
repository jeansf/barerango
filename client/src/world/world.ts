import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Engine } from '../../../shared/engine.ts';
import { AIM_MS, CARD_MS, CUP_MS, CUP_TILE, MONOPOLY_MS, STEP_MS } from '../../../shared/pace.ts';
import type { GameEvent, GameState, Tile } from '../../../shared/types.ts';
import { sfx } from '../sound.ts';
import { FONT, PLAYER } from '../theme.ts';
import { BAND, paintBoard } from './board.ts';
import { CARD, paintCard } from './card.ts';
import { COLUMNS, PITCH, type Spot } from './heap.ts';
import { Dice } from './dice.ts';
import { Fest, salute } from './fest.ts';
import { buildFrame, RIM } from './frame.ts';
import { buildings } from './houses.ts';
import { fuse, Kit } from './kit.ts';
import { coach, Landmarks } from './landmarks.ts';
import { at, CORNER, HALF, heading, isCorner, screen, SIDE, spin, tileAt, TOP } from './layout.ts';
import { buildLiving, wood } from './living.ts';
import { party as bunting } from './party.ts';
import { facing, piece } from './pieces.ts';
import { picture } from './portraits.ts';
import { type Land, Terrain } from './terrain.ts';

export type View = 'mesa' | 'sala';

/** Tamanho dos peões, das construções e das bandeiras sobre o tabuleiro. */
const PAWN = 0.84;
const BUILT = 0.96;
const FLAG = 0.7;

/** Quem prefere menos movimento vê as maquetes paradas. */
const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** De quanto em quanto tempo o trajeto do copo é enviado, e quantos pontos leva. */
const SHAKE_MS = 160;
const SHAKE_POINTS = 5;

/** Camada de desenho do copo e dos dados. */
const HAND = 3;
const UP = new THREE.Vector3(0, 1, 0);

/** Câmera fixa. `fov` pequeno e câmera longe aproximam a perspectiva isométrica. */
const VIEWS: Record<View, { pos: [number, number, number]; target: [number, number, number]; fov: number }> = {
  mesa: { pos: [1, 1.12, 1], target: [0, 0.2, 0], fov: 16 },
  // Entrada: mais baixa e perto, com o tabuleiro em primeiro plano e a sala só no fundo.
  sala: { pos: [1, 1.12, 1], target: [0.45, 0, 0.45], fov: 34 },
};

/** Casa, dono e nível na tela de entrada. */
const STAGE = [[1, 0, 2], [3, 0, 3], [5, 2, 1], [7, 2, 2], [9, 1, 2], [10, 1, 1], [14, 3, 3], [17, 0, 1], [19, 0, 4], [21, 2, 2], [23, 2, 1], [25, 3, 3], [26, 3, 2], [28, 1, 0], [29, 1, 1], [31, 1, 4]];
const PARTY = [10, 21, 25];

/** Um lado do tabuleiro visto da tela. */
export type Edge = 'tl' | 'tr' | 'br' | 'bl';
type Point = [number, number];

/** Para onde corre a leitura em cada lado e para onde fica o alto da placa, em (x, z). */
const EDGES: Record<Edge, { along: Point; up: Point; near: boolean }> = {
  tl: { along: [0, -1], up: [-1, 0], near: false },
  tr: { along: [1, 0], up: [0, -1], near: false },
  br: { along: [0, -1], up: [-1, 0], near: true },
  bl: { along: [1, 0], up: [0, -1], near: true },
};

interface Slot {
  key: string;
  marker: THREE.Group | null;
  build: THREE.Group | null;
}

export class World {
  onPick: (tile: number | null) => void = () => {};
  /** O mouse passou por cima de uma casa, ou saiu do tabuleiro. */
  onHover: (tile: number | null, x: number, y: number) => void = () => {};
  /** Frente da carta que está na tela, e onde ela para, em pixels. */
  private slabs: { corner: THREE.Vector3; dir: THREE.Vector3; normal: THREE.Vector3; down: THREE.Vector3; w: number }[] = [];
  card: { face: HTMLCanvasElement; x: number; y: number; h: number } | null = null;
  /** Pegou o copo (true) ou desistiu dele (false). */
  onHold: (on: boolean) => void = () => {};
  /** Festa no estádio para o jogador que chegou à Copa; `null` quando acaba. */
  onFest: (p: number | null) => void = () => {};
  /** Soltou o copo: vale como lançar os dados. */
  onThrow: () => void = () => {};
  /** Por onde o copo passou desde o último aviso, para os outros verem; `null` se foi largado. */
  onShake: (path: number[] | null) => void = () => {};
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.5, 3000);
  private dice: Dice;
  /** Peão de cada jogador, escolhido na sala de espera. */
  pawns: number[] = [];
  private pieces: THREE.Group[] = [];
  /** Casa em que cada peça aparece agora. */
  private spots: number[] = [];
  private slots: Slot[];
  private terrain: Terrain;
  private land: Land[];
  private tweens = new Set<{ t: number; ms: number; step: (k: number) => void; done: () => void }>();
  private glow: THREE.Mesh;
  /** Casa onde o peão em movimento vai parar: moldura e um véu leve na cor do jogador. */
  private goal: THREE.Mesh;
  private haze: THREE.Mesh;
  private select: THREE.Mesh;
  /** Seta sobre o peão de quem joga agora. */
  private marker = new THREE.Group();
  private arrow: THREE.Object3D;
  private paint: THREE.MeshBasicMaterial[] = [];
  private active: number | null = null;
  private idle = 0;
  private marks = new Landmarks();
  private tiles: Tile[];
  private frames: THREE.Mesh[];
  private veils: THREE.Mesh[];
  private flags = new Map<number, THREE.Object3D>();
  private view: View = 'sala';
  private inset = { left: 0, right: 0, top: 0, bottom: 0 };
  /** Camada em que o copo e os dados passam por cima dos cartões, e os contornos deles na tela. */
  readonly cover = document.createElement('canvas');
  shields: Point[][] = [];
  private near: { zoom: number; side: number; lift: number } | null = null;
  private armed = false;
  private holding = false;
  /** Trajeto do copo ainda não enviado, e quando foi o último envio. */
  private trail: number[] = [];
  private sent = 0;
  private marked = 0;
  /** Copo na mão de outro jogador: pontos a percorrer e há quanto tempo não chega nada. */
  private far: { path: number[]; idle: number; next: number } | null = null;
  private cupRing: THREE.Mesh;
  private slow = 0;
  /** Placas de madeira dos jogadores, encostadas no tabuleiro. */
  private planks = new THREE.Group();
  private timber = new THREE.MeshStandardMaterial({ map: wood('#2a1810', '#55331f', '#7c5030', 1, [0.35, 0.35]), roughness: 0.5 });
  /** O tabuleiro está arrumado para a entrada, sem partida. */
  private staged = false;
  /** Muda a cada arrumação da mesa: interrompe o passeio dos peões da entrada. */
  private outing = 0;
  /** De onde a câmera olha na entrada, para o vaivém lento em volta da mesa. */
  private eye = { from: new THREE.Vector3(), to: new THREE.Vector3() };

  constructor(canvas: HTMLCanvasElement, engine: Engine, tiles: Tile[]) {
    this.tiles = tiles;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor('#000000', 1);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28;
    pmrem.dispose();

    // Luz da janela, difusa, e o rebatimento das paredes claras.
    const sun = new THREE.DirectionalLight('#ffeeda', 2.1);
    sun.position.set(-34, 36, -22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 5, far: 110 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 7;
    this.scene.add(sun, new THREE.HemisphereLight('#f6f3ec', '#b39f88', 1.45));

    this.scene.add(fuse(buildLiving()));

    const max = Math.min(this.renderer.capabilities.maxTextureSize, matchMedia('(max-width: 800px)').matches ? 2048 : 4096);
    const map = new THREE.CanvasTexture(paintBoard(tiles, max));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(SIDE, SIDE).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map, color: '#f0f0f0' }));
    face.position.y = TOP - 0.006;
    face.receiveShadow = true;
    this.terrain = new Terrain(tiles, map.anisotropy);
    this.scene.add(buildFrame(), face, this.terrain.group, this.marks.group);

    this.dice = new Dice(engine);
    this.dice.knock = sfx.knock;
    this.scene.add(this.dice.group, this.dice.cup);
    for (const o of this.scene.children) if (o instanceof THREE.Light) o.layers.enable(HAND);
    for (const o of [this.dice.group, this.dice.cup]) o.traverse((m) => m.layers.enable(HAND));
    this.cover.className = 'cover';

    this.land = tiles.map(() => ({ owner: null, level: 0, rent: 0, party: false, dark: false }));
    this.terrain.update(this.land);
    this.slots = tiles.map(() => ({ key: '', marker: null, build: null }));
    const outline = (color: string) => {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }));
      m.position.y = TOP + 0.012;
      m.visible = false;
      this.scene.add(m);
      return m;
    };
    // Realce de várias casas: moldura nas escolhidas e véu sobre as demais.
    this.frames = tiles.map((_, i) => {
      const m = outline('#ffffff');
      this.outline(m, i);
      m.visible = false;
      return m;
    });
    this.veils = tiles.map((_, i) => {
      const w = isCorner(i) ? CORNER : 1;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, CORNER).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#0c1c21', transparent: true, opacity: 0.62, depthWrite: false }));
      const [x, z] = at(i);
      m.position.set(x, TOP + 0.008, z);
      m.rotation.y = isCorner(i) ? 0 : spin(i);
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    this.glow = outline('#f0c04a');
    this.select = outline('#ffffff');
    this.goal = outline('#ffffff');
    this.haze = outline('#ffffff');
    this.haze.renderOrder = -1;
    this.arrow = this.buildMarker();
    this.cupRing = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.69, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f0c04a', transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.cupRing.visible = false;
    this.scene.add(this.marker, this.cupRing, this.planks);

    this.picking(canvas);
    addEventListener('resize', () => this.resize());
    this.resize();

    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.adapt(dt);
      this.tick(dt, now);
    });
  }

  // ---- quadro a quadro ----

  private tick(dt: number, now: number) {
    for (const tw of [...this.tweens]) {
      tw.t += dt * 1000;
      const k = Math.min(1, tw.t / tw.ms);
      tw.step(k);
      if (k === 1) {
        this.tweens.delete(tw);
        tw.done();
      }
    }
    this.relay(dt, now);
    this.dice.update(dt);
    const pulse = 0.55 + Math.sin(now / 260) * 0.3;
    (this.glow.material as THREE.MeshBasicMaterial).opacity = pulse;
    (this.goal.material as THREE.MeshBasicMaterial).opacity = 0.35 + pulse * 0.6;
    (this.haze.material as THREE.MeshBasicMaterial).opacity = 0.1 + pulse * 0.25;
    for (const f of this.frames) (f.material as THREE.MeshBasicMaterial).opacity = 0.55 + pulse * 0.5;
    (this.cupRing.material as THREE.MeshBasicMaterial).opacity = pulse;
    this.follow(now / 1000);
    if (!STILL) {
      const t = now / 1000;
      this.marks.tick(t, dt);
      this.terrain.tick(t);
      for (const f of this.flags.values()) f.userData.tick?.(t);
    }
    if (this.view === 'sala' && !STILL) {
      const { from, to } = this.eye;
      this.camera.position.copy(from).sub(to).applyAxisAngle(UP, Math.sin(now / 5200) * 0.13).add(to);
      this.camera.lookAt(to);
    }
    this.lift();
    // Com a mesa parada, as sombras das maquetes podem andar mais devagar que o resto.
    this.renderer.shadowMap.needsUpdate = this.tweens.size > 0 || this.dice.moving || this.holding || !!this.far || ++this.idle % 5 === 0;
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Os cartões dos jogadores ficam na página, por cima da mesa. Onde o copo e os dados passam por eles,
   * são desenhados outra vez numa camada acima dos cartões.
   */
  private lift() {
    const { cup, group, rest, size } = this.dice;
    const away = this.dice.moving || cup.position.distanceToSquared(rest) > 0.001;
    this.cover.hidden = !away || !this.shields.length || this.view !== 'mesa';
    if (this.cover.hidden) return;
    const high = new THREE.Vector3(0, 1.2 * size, 0).applyQuaternion(cup.quaternion).add(cup.position);
    const spots = [cup.position, high, ...group.children.map((d) => d.getWorldPosition(new THREE.Vector3()))];
    const marks = spots.map((p) => this.px(p.x, p.y, p.z));
    const [a, b] = [this.px(0, 0, 0), this.px(1, 0, -1)];
    const pad = (Math.abs(b[0] - a[0]) / Math.SQRT2) * 0.8 * size;
    const x0 = Math.max(0, Math.floor(Math.min(...marks.map((m) => m[0])) - pad));
    const y0 = Math.max(0, Math.floor(Math.min(...marks.map((m) => m[1])) - pad));
    const w = Math.min(innerWidth, Math.ceil(Math.max(...marks.map((m) => m[0])) + pad)) - x0;
    const h = Math.min(innerHeight, Math.ceil(Math.max(...marks.map((m) => m[1])) + pad)) - y0;
    if (w <= 0 || h <= 0) return void (this.cover.hidden = true);
    const r = this.renderer;
    const dpr = r.getPixelRatio();
    r.setScissorTest(true);
    r.setScissor(x0, innerHeight - y0 - h, w, h);
    r.setClearColor('#000000', 0);
    this.camera.layers.set(HAND);
    r.render(this.scene, this.camera);
    this.camera.layers.set(0);
    r.setClearColor('#000000', 1);
    r.setScissorTest(false);
    const [cw, ch] = [Math.round(w * dpr), Math.round(h * dpr)];
    this.cover.width = cw;
    this.cover.height = ch;
    this.cover.style.cssText = `width:${w}px;height:${h}px;transform:translate(${x0}px,${y0}px)`;
    const c = this.cover.getContext('2d')!;
    c.beginPath();
    for (const quad of this.shields) {
      quad.forEach(([x, y], k) => c[k ? 'lineTo' : 'moveTo']((x - x0) * dpr, (y - y0) * dpr));
      c.closePath();
    }
    c.clip();
    c.drawImage(r.domElement, Math.round(x0 * dpr), Math.round(y0 * dpr), cw, ch, 0, 0, cw, ch);
  }

  /** Indicador grande de quem joga: impossível não ver de que peão é a vez. */
  private buildMarker() {
    const flat = (color: string, opacity: number, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, ...extra });
    const arrow = new THREE.Group();
    // Contorno branco por trás, seta colorida na frente.
    const cone = (r: number, h: number, m: THREE.Material, y: number) => new THREE.Mesh(new THREE.ConeGeometry(r, h, 4).rotateX(Math.PI).translate(0, y, 0), m);
    const edge = flat('#ffffff', 1, { side: THREE.BackSide, depthWrite: true });
    const body = flat('#ffffff', 1, { depthWrite: true });
    arrow.add(cone(0.225, 0.36, edge, 0.005), cone(0.165, 0.27, body, 0.018));
    this.paint = [body];
    this.marker.add(arrow);
    this.marker.visible = false;
    return arrow;
  }

  private follow(t: number) {
    const g = this.active === null ? undefined : this.pieces[this.active];
    this.marker.visible = !!g?.visible;
    if (!g) return;
    this.marker.position.set(g.position.x, TOP, g.position.z);
    this.arrow.position.y = g.position.y - TOP + 1.12 + Math.abs(Math.sin(t * 3.4)) * 0.17;
    this.arrow.rotation.y = t * 1.6;
  }

  /** Põe o indicador sobre o peão de `p`. */
  private focus(p: number | null) {
    this.active = p;
    if (p !== null) for (const m of this.paint) m.color.set(PLAYER[p]);
  }

  /** Baixa a resolução em máquinas que não acompanham. */
  private adapt(dt: number) {
    this.slow = this.slow * 0.97 + (dt > 0.032 ? 1 : 0) * 0.03;
    const ratio = this.renderer.getPixelRatio();
    if (this.slow > 0.8 && ratio > 0.75) {
      this.renderer.setPixelRatio(Math.max(0.75, ratio * 0.75));
      this.resize();
      this.slow = 0;
    }
  }

  private tween(ms: number, step: (k: number) => void): Promise<void> {
    // Com a aba oculta não há quadros: conclui na hora.
    if (document.hidden) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done) => this.tweens.add({ t: 0, ms, step, done }));
  }

  /** Conclui na hora tudo o que está em andamento. */
  flush() {
    for (const tw of [...this.tweens]) {
      this.tweens.delete(tw);
      tw.step(1);
      tw.done();
    }
    this.dice.finish();
  }

  private resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.look(this.view);
  }

  /**
   * Chega o mais perto que der sem o conjunto sair da área livre `[esquerda, alto, direita, baixo]`, em pixels.
   * `extent` diz quanto da tela a mesa ocupa agora.
   */
  fit([x0, y0, x1, y1]: number[], extent: () => number[]) {
    this.near = { zoom: 1, side: 0, lift: 0 };
    for (let k = 0; k < 5; k++) {
      this.look(this.view);
      const [a, b, c, d] = extent();
      this.near.zoom *= Math.min((x1 - x0) / (c - a), (y1 - y0) / (d - b));
      this.near.side += (a + c - x0 - x1) / 2;
      this.near.lift += (b + d - y0 - y1) / 2;
    }
    this.look(this.view);
  }

  /** Miolo do tabuleiro na tela, sem as casas: centro e tamanho do losango. */
  heart() {
    const r = HALF - CORNER;
    const [x, top] = this.px(-r, TOP, -r);
    const [left] = this.px(-r, TOP, r);
    return { x, y: this.px(0, TOP, 0)[1], w: (x - left) * 2, h: this.px(r, TOP, r)[1] - top };
  }

  /** Margens ocupadas pelos painéis. São fixas, para o tabuleiro nunca sair do lugar. */
  setInset(inset: World['inset']) {
    this.inset = inset;
    this.near = null;
    this.look(this.view);
  }

  look(view: View) {
    if (view === 'mesa' && this.staged) this.reset();
    this.view = view;
    const v = VIEWS[view];
    const { left, right, top, bottom } = this.inset;
    const to = new THREE.Vector3(...v.pos);
    const target = new THREE.Vector3(...v.target);
    if (view === 'mesa') {
      // Afasta o quanto for preciso para o tabuleiro caber na área livre.
      const w = (innerWidth - left - right) / innerHeight;
      const h = (innerHeight - top - bottom) / innerHeight;
      // Em tela estreita, olha mais de cima: o losango ocupa melhor a altura.
      if (w < 0.8) to.y = 1.75;
      const span = this.near ? 11 / this.near.zoom : Math.max(16.3 / w, (w < 0.8 ? 14 : 10.9) / h);
      to.setLength(span / (2 * Math.tan((v.fov * Math.PI) / 360))).add(target);
    }
    // Em pé, o tabuleiro fica na metade de cima e a janela de entrada embaixo.
    let lift = (bottom - top) / 2;
    if (view === 'sala') {
      const w = innerWidth / innerHeight;
      to.setLength(Math.max(18.5, 27 / w)).add(target);
      if (w < 0.8) lift += innerHeight * 0.25;
    }
    this.camera.position.copy(to);
    this.eye.from.copy(to);
    this.eye.to.copy(target);
    this.camera.fov = v.fov;
    this.camera.lookAt(target);
    const near = view === 'mesa' ? this.near : null;
    this.camera.setViewOffset(innerWidth, innerHeight, near ? near.side : (right - left) / 2, near ? near.lift : lift, innerWidth, innerHeight);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    // O copo cresce em tela pequena para caber no dedo.
    const unit = innerHeight / (2 * to.distanceTo(target) * Math.tan((v.fov * Math.PI) / 360));
    const size = view === 'mesa' ? Math.min(2, Math.max(0.85, 48 / unit)) : 1;
    // Embaixo, à direita da barra e das placas dos jogadores; em tela estreita, abaixo do tabuleiro.
    const [x, z] = innerWidth / innerHeight < 0.8 ? screen(0, 8.75 + size) : [8.5 + (size - 1) * 1.8, 0.3 + (size - 1) * 0.6];
    this.dice.place(x, z, size);
    this.cupRing.position.set(x, 0.02, z);
    this.cupRing.scale.setScalar(size);
  }

  // ---- copo de dados ----

  /** Libera o copo na vez de quem está nesta tela. */
  arm(on: boolean) {
    this.armed = this.cupRing.visible = on;
    if (!on && this.holding) this.letGo();
    if (!on) this.renderer.domElement.style.cursor = '';
  }

  /** Larga o copo sem lançar. */
  private letGo() {
    this.holding = false;
    this.dice.cancel();
    this.onHold(false);
    this.onShake(null);
  }

  /** Mostra o copo que outro jogador está chacoalhando. */
  shake(path: number[] | null) {
    if (this.holding || document.hidden) return;
    if (!path) {
      if (this.far) this.dice.cancel();
      this.far = null;
      return;
    }
    if (!this.far) {
      if (this.dice.moving) return;
      this.dice.grab();
      this.far = { path: [], idle: 0, next: 0 };
    }
    this.far.idle = 0;
    this.far.path.push(...path);
    // Se atrasou, pula para o trecho mais recente.
    if (this.far.path.length > 40) this.far.path.splice(0, this.far.path.length - 24);
  }

  /** A cada quadro: envia o trajeto do meu copo ou segue o do outro. */
  private relay(dt: number, now: number) {
    if (this.holding && now - this.sent > (this.trail.length ? SHAKE_MS : 800)) {
      this.sent = now;
      this.onShake(this.trail.splice(0));
    }
    const far = this.far;
    if (!far) return;
    far.idle += dt;
    // Quem estava com o copo sumiu.
    if (far.idle > 3) return this.shake(null);
    far.next -= dt * 1000;
    if (far.next > 0 || !far.path.length) return;
    far.next = SHAKE_MS / SHAKE_POINTS;
    const [dx, dz] = far.path.splice(0, 2);
    this.dice.aim(this.dice.rest.x + dx, this.dice.rest.z + dz);
  }

  /** Onde o copo aparece na tela, em pixels. */
  cupAt(): { x: number; y: number; r: number } {
    const base = this.dice.rest.clone();
    const toPx = (p: THREE.Vector3) => {
      p.project(this.camera);
      return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
    };
    const [x, y] = toPx(base.clone().setY(base.y + 0.45 * this.dice.size));
    const [, foot] = toPx(base);
    return { x, y, r: Math.max(34, (foot - y) * 2.2) };
  }

  /** Um ponto da mesa na tela, em pixels. */
  private px(x: number, y: number, z: number): Point {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
  }

  /** De onde sai o dinheiro do banco: o alto do prédio da Partida. */
  bankOnScreen(): Point {
    const [x, z] = at(0, 0, -0.42);
    return this.px(x, TOP + 0.7, z);
  }

  /** Pixels que o tabuleiro ocupa, contando o estádio no vértice de cima: esquerda, alto, direita, baixo. */
  bounds() {
    const r = HALF + RIM;
    return [this.px(-r, TOP, r)[0], this.px(-r, TOP + 0.75, -r)[1], this.px(r, TOP, -r)[0], this.px(r, TOP, r)[1]];
  }

  /** Centro do tabuleiro e distância até os vértices, em pixels. */
  diamond() {
    const r = HALF + RIM;
    const [x, y] = this.px(0, TOP, 0);
    return { x, y, w: this.px(r, TOP, -r)[0] - x, up: y - this.px(-r, TOP, -r)[1], down: this.px(r, TOP, r)[1] - y };
  }

  /**
   * Monta as placas dos jogadores em volta do tabuleiro e devolve os quatro cantos de cada uma na tela,
   * em sentido horário a partir do alto à esquerda. `shift` desloca ao longo do lado, no sentido da leitura.
   */
  setPlates(list: { edge: Edge; shift: number; w: number; h: number }[]): Point[][] {
    for (const o of this.planks.children) (o as THREE.Mesh).geometry.dispose();
    this.planks.clear();
    this.slabs = [];
    return list.map(({ edge, shift, w, h }) => {
      const { along, up, near } = EDGES[edge];
      const dir = new THREE.Vector3(along[0], 0, along[1]);
      const lift = near ? 0.1 : 0.34;
      const rise = new THREE.Vector3(up[0], 0, up[1]).multiplyScalar(Math.cos(lift)).setY(Math.sin(lift));
      // Pé da placa: do lado de cá ela desce do tabuleiro para a mesa; do lado de lá, sobe para longe dele.
      const far = HALF + RIM + (near ? 0.14 + h * Math.cos(lift) : 0.4);
      const foot = new THREE.Vector3(up[0], 0, up[1]).multiplyScalar(near ? -far : far).addScaledVector(dir, shift).setY(0.12);
      const corner = (a: number, b: number) => {
        const p = foot.clone().addScaledVector(dir, a * w).addScaledVector(rise, b * h);
        return this.px(p.x, p.y, p.z);
      };
      const normal = rise.clone().cross(dir).negate();
      if (normal.y < 0) normal.negate();
      const plank = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.11, h - 0.04), this.timber);
      plank.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(dir, normal, dir.clone().cross(normal)));
      plank.position.copy(foot).addScaledVector(rise, h / 2).addScaledVector(normal, -0.058);
      plank.castShadow = plank.receiveShadow = true;
      this.planks.add(plank);
      this.slabs.push({ corner: foot.clone().addScaledVector(dir, -w / 2).addScaledVector(rise, h), dir, normal, down: rise.clone().negate(), w });
      return [corner(-0.5, 1), corner(0.5, 1), corner(0.5, 0), corner(-0.5, 0)];
    });
  }

  /** Lugar dos montes de dinheiro sobre a placa `p`: centro do primeiro e largura da cédula, em frações da largura da placa. */
  onPlate(p: number, u: number, v: number, note: number): Spot {
    const { corner, dir, normal, down, w } = this.slabs[p];
    const at = corner.clone().addScaledVector(dir, u * w).addScaledVector(down, v * w);
    const size = note * w;
    const matrix = new THREE.Matrix4().makeBasis(dir.clone().multiplyScalar(size), normal.clone().multiplyScalar(size), down.clone().multiplyScalar(size)).setPosition(at);
    // Retângulo de tela em volta da fila, com folga para cima, por onde as cédulas caem.
    const last = at.clone().addScaledVector(dir, (COLUMNS - 1) * PITCH * size);
    const [[x0, y0], [x1, y1]] = [this.px(at.x, at.y, at.z), this.px(last.x, last.y, last.z)];
    const r = Math.abs(this.px(at.x + size, at.y, at.z)[0] - x0);
    const [left, top] = [Math.round(Math.min(x0, x1) - r), Math.round(Math.min(y0, y1) - r * 1.8)];
    const rect = { x: left, y: top, w: Math.round(Math.max(x0, x1) + r) - left, h: Math.round(Math.max(y0, y1) + r) - top };
    const camera = this.camera.clone();
    const { offsetX, offsetY } = this.camera.view!;
    camera.setViewOffset(innerWidth, innerHeight, offsetX + rect.x, offsetY + rect.y, rect.w, rect.h);
    camera.updateMatrixWorld();
    return { matrix, camera, rect };
  }

  /** Centro de uma casa na tela, em pixels. */
  tileOnScreen(i: number): [number, number] {
    const [x, z] = at(i, 0, isCorner(i) ? 0 : -0.1);
    const p = new THREE.Vector3(x, TOP, z).project(this.camera);
    return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
  }

  // ---- ponteiro ----

  private picking(canvas: HTMLCanvasElement) {
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const point = (e: PointerEvent, y: number) => {
      ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), this.camera);
      plane.constant = -y;
      return ray.ray.intersectPlane(plane, new THREE.Vector3());
    };
    const onCup = (e: PointerEvent) => {
      if (!this.armed) return false;
      const { x, y, r } = this.cupAt();
      return Math.hypot(e.clientX - x, e.clientY - y) < r;
    };
    let down: [number, number] = [0, 0];
    canvas.addEventListener('pointerdown', (e) => {
      down = [e.clientX, e.clientY];
      if (this.holding || !onCup(e)) return;
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
      this.holding = true;
      this.dice.grab();
      this.trail = [0, 0];
      this.sent = this.marked = 0;
      this.onHold(true);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.holding) {
        const p = point(e, TOP + 1);
        if (!p) return;
        this.dice.aim(p.x, p.z);
        if (e.timeStamp - this.marked < SHAKE_MS / SHAKE_POINTS) return;
        this.marked = e.timeStamp;
        this.trail.push(...[p.x - this.dice.rest.x, p.z - this.dice.rest.z].map((v) => Math.round(v * 100) / 100));
        return;
      }
      canvas.style.cursor = onCup(e) ? 'grab' : '';
      if (e.pointerType !== 'mouse' || this.view === 'sala') return;
      const hit = onCup(e) ? null : point(e, TOP);
      this.onHover(hit && tileAt(hit.x, hit.z), e.clientX, e.clientY);
    });
    canvas.addEventListener('pointerleave', () => this.onHover(null, 0, 0));
    canvas.addEventListener('pointercancel', () => this.holding && this.letGo());
    canvas.addEventListener('pointerup', (e) => {
      if (this.holding) {
        this.holding = false;
        canvas.style.cursor = '';
        this.onThrow();
        return;
      }
      if (this.view === 'sala' || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const hit = point(e, TOP);
      this.onPick(hit && tileAt(hit.x, hit.z));
    });
  }

  private outline(m: THREE.Mesh, tile: number | null) {
    m.visible = tile !== null;
    if (tile === null) return;
    const w = (isCorner(tile) ? CORNER : 1) / 2;
    const h = CORNER / 2;
    const b = 0.07;
    const shape = new THREE.Shape([[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => new THREE.Vector2(x, y)));
    shape.holes.push(new THREE.Path([[-w + b, -h + b], [-w + b, h - b], [w - b, h - b], [w - b, -h + b]].map(([x, y]) => new THREE.Vector2(x, y))));
    m.geometry.dispose();
    m.geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    const [x, z] = at(tile);
    m.position.set(x, TOP + 0.012, z);
    m.rotation.y = isCorner(tile) ? 0 : spin(tile);
  }

  /** Acende de leve a casa de destino do peão de alguém. */
  private aim(tile: number | null, p = 0) {
    this.outline(this.goal, tile);
    this.haze.visible = tile !== null;
    if (tile === null) return;
    this.haze.geometry.dispose();
    this.haze.geometry = new THREE.PlaneGeometry(isCorner(tile) ? CORNER : 1, CORNER).rotateX(-Math.PI / 2);
    this.haze.position.copy(this.goal.position).setY(TOP + 0.01);
    this.haze.rotation.y = this.goal.rotation.y;
    for (const m of [this.goal, this.haze]) (m.material as THREE.MeshBasicMaterial).color.set(PLAYER[p]);
  }

  highlight(tile: number | null) {
    this.outline(this.select, tile);
  }

  /** Destaca casas; com `dim`, escurece o resto do tabuleiro. */
  mark(tiles: number[] | null, color = '#f0c04a', dim = false, chosen: number[] = []) {
    this.frames.forEach((f, i) => {
      f.visible = !!tiles?.includes(i);
      (f.material as THREE.MeshBasicMaterial).color.set(chosen.includes(i) ? '#3ddc7a' : color);
    });
    this.veils.forEach((v, i) => (v.visible = dim && !!tiles && !tiles.includes(i)));
  }

  // ---- estado ----

  /** Uma partida de mentira, para o tabuleiro não ficar vazio na tela de entrada. */
  stage() {
    this.reset();
    this.pawns = [0, 5, 2, 4];
    this.spots = [3, 26, 13, 21];
    this.pieces = this.spots.map((_, p) => {
      const g = fuse(piece(this.pawns[p], p));
      g.scale.multiplyScalar(PAWN);
      this.scene.add(g);
      return g;
    });
    this.pieces.forEach((_, p) => this.park(p));
    for (const [i, owner, level] of STAGE) this.deed(i, owner, level);
    for (const i of PARTY) this.flag(i, true, 0);
    this.staged = true;
    if (!STILL) void this.stroll();
  }

  /** Na entrada, a partida de mentira anda sozinha e em silêncio: os peões dão a volta, compram e constroem. */
  private async stroll() {
    const outing = this.outing;
    const off = () => outing !== this.outing;
    // Relógio de verdade: com a aba oculta, os movimentos terminam na hora e o laço não pode disparar.
    const rest = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
    for (let turn = 0; ; turn++) {
      await rest(700);
      if (off()) return;
      if (document.hidden) continue;
      const p = turn % this.pieces.length;
      this.focus(p);
      await rest(500);
      for (let n = 2 + Math.floor(Math.random() * 5); n > 0 && !off(); n--) await this.hop(p, (this.spots[p] + 1) % 32, 300, 0.4);
      if (off()) return;
      const i = this.spots[p];
      const { owner, level } = this.land[i];
      if (this.tiles[i].kind === 'lot' && (owner === null || owner === p || level < 4)) {
        this.deed(i, p, owner === p ? Math.min(4, level + 1) : owner === null ? 1 : 0);
        const { build, marker } = this.slots[i];
        const o = build ?? marker;
        const size = o?.scale.x ?? 1;
        // Sobe do chão com um pequeno exagero.
        await this.tween(420, (k) => o?.scale.setScalar(size * Math.max(0.01, 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2)));
      }
      if (off()) return;
    }
  }

  reset() {
    this.staged = false;
    this.outing++;
    this.far = null;
    this.flush();
    for (const p of this.pieces) this.scene.remove(p);
    this.pieces = [];
    this.spots = [];
    this.land = this.land.map(() => ({ owner: null, level: 0, rent: 0, party: false, dark: false }));
    this.slots.forEach((_, i) => this.deed(i, null, 0));
    for (const f of this.flags.values()) this.scene.remove(f);
    this.flags.clear();
    this.mark(null);
    this.arm(false);
    this.outline(this.glow, null);
    this.aim(null);
    this.outline(this.select, null);
    this.focus(null);
  }

  sync(s: GameState) {
    if (this.pieces.length !== s.players.length) {
      this.reset();
      this.pieces = s.players.map((_, p) => {
        const g = fuse(piece(this.pawns[p] ?? p, p));
        g.scale.multiplyScalar(PAWN);
        this.scene.add(g);
        return g;
      });
    }
    this.spots = s.players.map((p) => p.pos);
    this.pieces.forEach((g, p) => {
      g.visible = !s.players[p].out;
      this.park(p);
    });
    if (s.phase.k !== 'over') this.dice.lining.color.set(PLAYER[s.actor]);
    this.land = s.deeds.map((d, i) => ({ owner: d.owner, level: d.level, rent: s.rent[i], party: d.party, dark: d.dark > s.round }));
    s.deeds.forEach((d, i) => {
      this.deed(i, d.owner, d.level);
      this.flag(i, d.party, d.cups);
    });
    if (s.dice[0]) this.dice.show(s.dice);
    const over = s.phase.k === 'over';
    this.aim(null);
    this.outline(this.glow, s.phase.k === 'buy' || s.phase.k === 'build' || s.phase.k === 'takeover' || s.phase.k === 'duel' ? s.phase.tile : null);
    this.focus(over ? null : s.actor);
  }

  /** Vaga da peça na casa: lugares fixos para que não se sobreponham. */
  private stand(p: number, tile: number): [number, number] {
    if (this.pieces.length > 4) {
      const row = p >> 1;
      if (isCorner(tile)) return at(tile, (p % 2 ? 1 : -1) * [0.8, 0.52, 0.22][row], [0.04, 0.36, 0.66][row]);
      return at(tile, p % 2 ? 0.25 : -0.25, [-0.16, 0.19, 0.54][row]);
    }
    if (isCorner(tile)) return at(tile, (p % 2 ? 1 : -1) * (p < 2 ? 0.66 : 0.29), p < 2 ? 0.12 : 0.5);
    return at(tile, p % 2 ? 0.23 : -0.23, p < 2 ? -0.08 : 0.42);
  }

  private park(p: number) {
    const [x, z] = this.stand(p, this.spots[p]);
    this.pieces[p].position.set(x, TOP, z);
    this.pieces[p].rotation.y = facing(this.pawns[p] ?? p, heading(this.spots[p]));
  }

  private deed(i: number, owner: number | null, level: number) {
    if (this.land[i].owner !== owner || this.land[i].level !== level) this.land[i] = { ...this.land[i], owner, level, rent: 0, dark: owner !== null && this.land[i].dark };
    this.terrain.update(this.land);
    const key = `${owner}/${level}`;
    const slot = this.slots[i];
    if (slot.key === key) return;
    slot.key = key;
    for (const o of [slot.marker, slot.build]) {
      if (!o) continue;
      this.scene.remove(o);
      o.traverse((m) => {
        if (m instanceof THREE.Mesh) {
          m.geometry.dispose();
        }
      });
    }
    slot.marker = slot.build = null;
    if (owner === null) return;
    const place = <T extends THREE.Object3D>(o: T, dx: number, y: number, dz: number) => {
      const [x, z] = at(i, dx, dz);
      o.position.set(x, y, z);
      o.rotation.y = spin(i);
      if (o.userData.turn) (o.userData.turn as THREE.Object3D).rotation.y = Math.PI / 4 - spin(i);
      this.scene.add(o);
      return o;
    };
    slot.marker = place(this.banner(owner), -0.1, TOP, -0.75);
    slot.marker.scale.setScalar(FLAG);
    if (level) {
      slot.build = place(buildings(level, owner, this.tiles[i].group), 0, TOP, -CORNER / 2 + BAND / 2);
      slot.build.scale.setScalar(BUILT);
    }
  }

  /** Bandeira do dono, com o retrato do peão, sempre virada para a câmera. */
  private banner(owner: number) {
    const g = new THREE.Group();
    const el = document.createElement('canvas');
    el.width = 192;
    el.height = 144;
    const c = el.getContext('2d')!;
    c.fillStyle = PLAYER[owner];
    c.fillRect(0, 0, 192, 144);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(96, 72, 62, 0, 7);
    c.fill();
    c.drawImage(picture(this.pawns[owner] ?? owner, owner), 34, 8, 124, 124);
    const map = new THREE.CanvasTexture(el);
    map.colorSpace = THREE.SRGBColorSpace;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.86, 8), new THREE.MeshLambertMaterial({ color: '#fbf8ef' }));
    pole.position.y = 0.43;
    pole.castShadow = true;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3, 8, 1), new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
    // Ondulação leve do pano
    const p = cloth.geometry.attributes.position;
    for (let k = 0; k < p.count; k++) p.setZ(k, Math.sin((p.getX(k) + 0.2) * 14) * 0.022);
    cloth.geometry.computeVertexNormals();
    cloth.castShadow = true;
    const turn = new THREE.Group();
    cloth.position.set(0.2, 0.7, 0);
    turn.add(cloth);
    g.add(pole, turn);
    g.userData.turn = turn;
    return g;
  }

  /** Varal de bandeirinhas nos terrenos em festa; na sede da Copa, a taça e foguetinhos. */
  private flag(i: number, party: boolean, cups: number) {
    const key = i * 100 + cups * 2 + Number(party);
    const old = this.flags.get(i);
    if (old?.userData.key === key) return;
    if (old) this.scene.remove(old);
    this.flags.delete(i);
    if (!party && !cups) return;
    if (this.land[i].party !== party) {
      this.land[i] = { ...this.land[i], party };
      this.terrain.update(this.land);
    }
    const g = new THREE.Group();
    g.userData.key = key;
    if (party) {
      const strings = bunting();
      g.userData.tick = strings.userData.tick;
      g.add(strings);
    }
    if (cups) {
      const gold = new Kit();
      const [x, z] = [0.33, 0];
      gold.rod(0.055, 0.064, 0.04, '#5b3b29', x, 0, z).add(new THREE.LatheGeometry([[0, 0.03], [0.05, 0.03], [0.017, 0.06], [0.02, 0.12], [0.066, 0.18], [0.072, 0.265], [0.06, 0.265], [0, 0.19]].map(([a, b]) => new THREE.Vector2(a, b)), 20), '#f0b92c', x, 0, z).ball(0.05, '#ffd35c', x, 0.283, z);
      for (const s of [-1, 1]) gold.add(new THREE.TorusGeometry(0.036, 0.0085, 6, 14), '#f0b92c', x + s * 0.072, 0.21, z);
      const trophy = gold.build(true);
      // Cada Copa vale mais que a anterior: a taça cresce e traz o multiplicador escrito.
      const times = 1 + Math.min(5, cups);
      const big = 1.45 + times * 0.07;
      trophy.scale.setScalar(big);
      trophy.position.set(x * (1 - big), 0, z * (1 - big));
      const el = document.createElement('canvas');
      el.width = el.height = 128;
      const c = el.getContext('2d')!;
      c.arc(64, 64, 58, 0, 7);
      c.fillStyle = '#7a1f2b';
      c.fill();
      c.lineWidth = 7;
      c.strokeStyle = '#ffe9a6';
      c.stroke();
      c.fillStyle = '#ffffff';
      c.textAlign = 'center';
      c.font = `850 66px ${FONT}`;
      c.fillText(`${times}×`, 64, 87);
      const map = new THREE.CanvasTexture(el);
      map.colorSpace = THREE.SRGBColorSpace;
      // Sempre de frente e por cima de tudo, para se ler de qualquer lado.
      const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false }));
      badge.renderOrder = 6;
      badge.scale.setScalar(0.34);
      badge.position.set(x, 0.225 * big, z);
      const rockets = salute();
      const sway = g.userData.tick;
      g.userData.tick = (t: number) => {
        sway?.(t);
        rockets.userData.tick(t);
      };
      g.add(badge, trophy, rockets);
    }
    const [x, z] = at(i);
    g.position.set(x, TOP, z);
    g.rotation.y = spin(i);
    this.scene.add(g);
    this.flags.set(i, g);
  }

  // ---- animações ----

  async play(ev: GameEvent, before: GameState): Promise<void> {
    switch (ev.e) {
      case 'dice':
        this.far = null;
        if (document.hidden) this.dice.cancel();
        if (document.hidden) this.dice.show([ev.a, ev.b]);
        else await this.dice.roll([ev.a, ev.b], ev.s, sfx.knock);
        break;
      case 'move': {
        const dir = Math.sign(ev.n);
        const n = Math.abs(ev.n);
        // Trajetos longos (cartas) andam no mesmo tempo dos curtos.
        const ms = (Math.min(n, 12) * STEP_MS) / Math.max(n, 1);
        this.aim((ev.from + ev.n + 32) % 32, ev.p);
        await this.tween(AIM_MS, () => {});
        for (let k = 1; k <= n; k++) await this.hop(ev.p, (ev.from + dir * k + 32) % 32, ms, 0.35);
        this.aim(null);
        this.marks.cheer((ev.from + ev.n + 32) % 32);
        if ((ev.from + ev.n + 32) % 32 === CUP_TILE) await this.fest(ev.p);
        break;
      }
      case 'jail':
        sfx.loss();
        this.marks.cheer(8);
        await this.hop(ev.p, 8, 900, 3.2);
        break;
      case 'ride':
        this.marks.cheer(24);
        sfx.horn();
        await this.drive(ev.p, ev.from, ev.tile);
        break;
      case 'salary':
        this.marks.cheer(0);
        break;
      case 'card':
        await this.fetch(ev, before.players[ev.p].name);
        break;
      case 'duel':
        this.outline(this.glow, ev.tile);
        break;
      case 'buy':
        this.deed(ev.tile, ev.p, ev.level);
        if (ev.level) sfx.build();
        await Promise.all([this.drop(this.slots[ev.tile].marker), this.drop(this.slots[ev.tile].build), ...this.malls(ev.tile)]);
        break;
      case 'monopoly':
        this.mark(ev.tiles, PLAYER[ev.p]);
        await Promise.all(ev.tiles.map((i) => this.drop(this.slots[i].marker)));
        await this.tween(MONOPOLY_MS - 700, () => {});
        this.mark(null);
        break;
      case 'build':
        sfx.build();
        this.deed(ev.tile, ev.p, ev.level);
        await this.drop(this.slots[ev.tile].build);
        break;
      case 'takeover':
        this.deed(ev.tile, ev.p, before.deeds[ev.tile].level);
        await Promise.all([this.drop(this.slots[ev.tile].marker), this.drop(this.slots[ev.tile].build)]);
        break;
      case 'host':
        this.marks.cheer(16);
        if (ev.from !== null) this.flag(ev.from, before.deeds[ev.from].party, 0);
        this.flag(ev.tile, before.deeds[ev.tile].party, (ev.from === null ? 0 : before.deeds[ev.from].cups) + 1);
        await this.drop(this.flags.get(ev.tile) ?? null);
        break;
      case 'sell':
        this.deed(ev.tile, null, 0);
        break;
      case 'cupLeft':
        this.flag(ev.tile, before.deeds[ev.tile].party, 0);
        break;
      case 'quake':
        await this.quake(ev.tile);
        break;
      case 'fire':
        await this.blaze(ev.tile, () => this.deed(ev.tile, ev.to, ev.level));
        break;
      case 'dark':
        sfx.off();
        this.outline(this.glow, ev.tile);
        // Pisca antes de apagar.
        for (const on of [true, false, true, false, true]) {
          this.land[ev.tile] = { ...this.land[ev.tile], dark: on };
          this.terrain.update(this.land);
          await this.tween(on ? 90 : 170, () => {});
        }
        await this.tween(900, () => {});
        break;
      case 'party':
        this.flag(ev.tile, true, before.deeds[ev.tile].cups);
        await this.drop(this.flags.get(ev.tile) ?? null);
        await this.tween(700, () => {});
        break;
      case 'out':
        // Vende tudo e sai da mesa.
        this.land.forEach((l, i) => l.owner === ev.p && this.deed(i, null, 0));
        if (this.pieces[ev.p]) this.pieces[ev.p].visible = false;
        break;
      case 'deal':
        for (const [list, owner] of [[ev.give, ev.to], [ev.take, ev.p]] as const) {
          for (const t of list) this.deed(t, owner, before.deeds[t].level);
        }
        await Promise.all([...ev.give, ...ev.take].flatMap((i) => this.malls(i)));
        break;
      case 'turn':
        this.focus(ev.p);
        this.dice.lining.color.set(PLAYER[ev.p]);
        break;
    }
  }

  /** Copa do Mundo: anoitece na sala, o estádio cresce e acende, e os fogos abrem sobre o tabuleiro. */
  private async fest(p: number) {
    this.onFest(p);
    sfx.crowd();
    const arena = this.marks.model(CUP_TILE);
    const size = arena.scale.x;
    const secs = CUP_MS / 1000;
    const show = STILL ? null : new Fest(arena.position, PLAYER[p], secs);
    if (show) {
      show.onShot = (open) => (open ? sfx.burst() : sfx.rocket());
      this.scene.add(show.group);
    }
    await this.tween(CUP_MS, (k) => {
      const t = k * secs;
      // Anoitece e amanhece sem corte.
      const night = Math.min(1, t / 0.45, (secs - t) / 0.55);
      this.renderer.toneMappingExposure = 1 - 0.72 * night * night * (3 - 2 * night);
      const grown = Math.min(1, t / 0.6, (secs - t) / 0.45);
      arena.scale.setScalar(size * (1 + 0.75 * (1 + 2.2 * (grown - 1) ** 3 + 1.2 * (grown - 1) ** 2) + Math.abs(Math.sin(t * 7)) * 0.05 * grown));
      if (t < secs - 0.6) this.marks.cheer(CUP_TILE);
      show?.update(t, night);
    });
    this.renderer.toneMappingExposure = 1;
    arena.scale.setScalar(size);
    if (show) {
      this.scene.remove(show.group);
      show.dispose();
    }
    this.onFest(null);
  }

  /** Partículas saindo do quintal de uma casa. `move` posiciona cada uma: `k` de 0 a 1 e o sorteio dela. */
  private puff(tile: number, n: number, colors: string[], glow: boolean, ms: number, move: (o: THREE.Mesh, k: number, r: number[]) => void) {
    const g = new THREE.Group();
    const [x, z] = at(tile, 0, -CORNER / 2 + BAND / 2);
    g.position.set(x, TOP, z);
    g.rotation.y = spin(tile);
    const ball = new THREE.IcosahedronGeometry(1, 1);
    const skins = colors.map((color) => (glow ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, toneMapped: false, depthWrite: false }) : new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false })));
    const bits = Array.from({ length: n }, (_, i) => {
      const o = new THREE.Mesh(ball, skins[i % skins.length]);
      g.add(o);
      return { o, r: [Math.random(), Math.random(), Math.random(), Math.random()] };
    });
    this.scene.add(g);
    return this.tween(ms, (k) => bits.forEach(({ o, r }) => move(o, k, r))).then(() => {
      this.scene.remove(g);
      ball.dispose();
      skins.forEach((m) => m.dispose());
    });
  }

  /** Terremoto: a mesa treme, as casas afundam tortas e sobra a poeira; o terreno volta a ser de ninguém. */
  private async quake(tile: number) {
    const { build, marker } = this.slots[tile];
    const home = this.camera.position.clone();
    this.outline(this.glow, tile);
    sfx.quake();
    const dust = this.puff(tile, 26, ['#b89a6c', '#d3bd95', '#8f774f'], false, 2300, (o, k, r) => {
      const e = 1 - (1 - k) ** 2;
      o.position.set((r[0] - 0.5) * (0.7 + e * 1.3), 0.04 + r[1] * 0.75 * e, (r[2] - 0.5) * (0.35 + e));
      o.scale.setScalar((0.05 + r[3] * 0.11) * Math.sin(Math.min(1, k * 1.15) * Math.PI));
    });
    await this.tween(1500, (k) => {
      const force = STILL ? 0 : 0.16 * (1 - k);
      this.camera.position.set(home.x + (Math.random() - 0.5) * force, home.y + (Math.random() - 0.5) * force, home.z + (Math.random() - 0.5) * force);
      for (const o of [build, marker]) {
        if (!o) continue;
        o.position.y = TOP - k * k * 0.85;
        o.rotation.z = Math.sin(k * 40) * 0.05 + k * 0.25;
      }
    });
    this.camera.position.copy(home);
    this.deed(tile, null, 0);
    await dust;
  }

  /** Incêndio: o fogo sobe, e quando baixa falta um andar. */
  private async blaze(tile: number, burn: () => void) {
    this.outline(this.glow, tile);
    sfx.fire();
    const flames = this.puff(tile, 34, ['#ff5a1f', '#ff9a26', '#ffd84a'], true, 2100, (o, k, r) => {
      const life = (k * 3 + r[3]) % 1;
      const size = Math.sin(k * Math.PI) * (1 - life);
      o.position.set((r[0] - 0.5) * 0.7 * (1 - life * 0.5), 0.05 + life * (0.4 + r[1] * 0.45), (r[2] - 0.5) * 0.34);
      o.scale.set(size * 0.1, size * 0.17, size * 0.1);
    });
    await this.tween(1250, () => {});
    burn();
    await flames;
    await this.puff(tile, 12, ['#6b6f73', '#94989b'], false, 600, (o, k, r) => {
      o.position.set((r[0] - 0.5) * 0.6, 0.25 + k * 0.6, (r[2] - 0.5) * 0.3);
      o.scale.setScalar(0.09 * (1 - k));
    });
  }

  private hop(p: number, tile: number, ms: number, height: number) {
    this.spots[p] = tile;
    return this.leap(p, this.stand(p, tile), ms, height, heading(tile));
  }

  /** Salto do peão até um ponto qualquer da mesa. */
  private leap(p: number, [x, z]: [number, number], ms: number, height: number, look: number) {
    const g = this.pieces[p];
    if (!g) return Promise.resolve();
    const from = g.position.clone();
    const turn = facing(this.pawns[p] ?? p, look);
    let r0 = g.rotation.y;
    // Pelo caminho mais curto ao virar o canto.
    while (turn - r0 > Math.PI) r0 += Math.PI * 2;
    while (turn - r0 < -Math.PI) r0 -= Math.PI * 2;
    return this.tween(ms, (k) => {
      g.position.set(from.x + (x - from.x) * k, TOP + Math.sin(k * Math.PI) * height, from.z + (z - from.z) * k);
      g.rotation.y = r0 + (turn - r0) * k;
      if (k === 1 && !this.staged) sfx.step();
    });
  }

  /** Viagem: o peão sobe no ônibus, que dá a volta pelo tabuleiro até o destino. */
  private async drive(p: number, from: number, to: number) {
    const g = this.pieces[p];
    if (!g) return;
    const n = (to - from + 32) % 32;
    const path = new THREE.CatmullRomCurve3(Array.from({ length: n + 1 }, (_, k) => {
      const [x, z] = at((from + k) % 32, 0, 0.25);
      return new THREE.Vector3(x, TOP, z);
    }), false, 'catmullrom', 0.3);
    const bus = coach(PLAYER[p]);
    bus.scale.setScalar(1.7);
    this.scene.add(bus);
    this.spots[p] = to;
    const start = g.position.clone();
    await this.tween(1550, (k) => {
      const e = k * k * (3 - 2 * k);
      const at = path.getPointAt(e);
      const dir = path.getTangentAt(e);
      bus.position.copy(at).y += Math.abs(Math.sin(k * 60)) * 0.012;
      bus.rotation.y = Math.atan2(dir.z, -dir.x);
      const up = Math.min(1, k / 0.12);
      g.position.lerpVectors(start, at.setY(TOP + 0.33), up);
      g.rotation.y = facing(this.pawns[p] ?? p, bus.rotation.y);
    });
    this.scene.remove(bus);
    bus.geometry.dispose();
    await this.hop(p, to, 260, 0.35);
  }

  /** A carta de cima sai do monte, vira no ar e para, escrita, na frente de todos; depois de lida, volta. O peão não sai do lugar. */
  private async fetch(ev: Extract<GameEvent, { e: 'card' }>, name: string) {
    const card = this.marks.top;
    const rest = { p: card.position.clone(), q: card.quaternion.clone() };
    const face = paintCard(ev, name, this.pawns[ev.p] ?? ev.p, ev.p);
    this.marks.write(face);
    sfx.card();
    // Tamanho na tela, com folga para os painéis de cima e de baixo.
    const tall = Math.min(innerHeight * 0.6, (innerWidth * 0.8 * CARD.h) / CARD.w, 540);
    const aim = 0.46;
    this.card = { face, x: innerWidth / 2, y: innerHeight * aim, h: tall };
    const [right, up, out] = [0, 1, 2].map((k) => new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, k));
    const dist = this.camera.position.length() * 0.72;
    const high = 2 * dist * Math.tan((this.camera.fov * Math.PI) / 360);
    // O enquadramento desloca a imagem: desconta para a carta parar no meio da tela.
    const view = this.camera.view;
    const to = this.camera.position.clone().addScaledVector(out, -dist)
      .addScaledVector(right, ((view?.offsetX ?? 0) / innerHeight) * high)
      .addScaledVector(up, (0.5 - aim - (view?.offsetY ?? 0) / innerHeight) * high);
    const size = ((tall / innerHeight) * high) / CARD.h;
    // A frente da carta é a face de baixo: ela vira durante o voo.
    const turned = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right.clone(), out.clone().negate(), up.clone()));
    const fly = (k: number) => {
      const lift = Math.min(1, k / 0.35);
      const go = Math.max(0, (k - 0.3) / 0.7) ** 2;
      const e = go * go * (3 - 2 * go);
      card.position.copy(rest.p).setY(rest.p.y + lift * (2 - lift) * 0.8).lerp(to, e);
      card.quaternion.slerpQuaternions(rest.q, turned, Math.min(1, Math.max(0, (k - 0.25) / 0.7)));
      card.scale.setScalar(1 + lift * 0.35 * (1 - e) + (size - 1) * e);
    };
    await this.tween(CARD_MS.pick, fly);
    await this.tween(CARD_MS.read, () => {});
    await this.tween(CARD_MS.back, (k) => fly(1 - k));
    card.position.copy(rest.p);
    card.quaternion.copy(rest.q);
    card.scale.setScalar(1);
    this.card = null;
  }

  /** Trocou de dono um shopping: todos os que ele tem crescem juntos. */
  private malls(tile: number) {
    if (this.tiles[tile].kind !== 'mall') return [];
    const mine = this.tiles.map((_, i) => i).filter((i) => this.tiles[i].kind === 'mall' && this.land[i].owner === this.land[tile].owner);
    return mine.map((i) => {
      const o = this.terrain.props(i);
      return this.tween(600, (k) => o.scale.set(1, k < 1 ? 0.3 + 0.7 * k + Math.sin(k * Math.PI) * 0.35 : 1, 1));
    });
  }

  private drop(o: THREE.Object3D | null) {
    if (!o) return Promise.resolve();
    const y = o.position.y;
    const tall = o.scale.x;
    return this.tween(420, (k) => {
      o.position.y = y + (1 - k) ** 2 * 1.6;
      o.scale.y = k < 1 ? tall * (1 + (1 - k) * 0.3) : tall;
    });
  }
}
