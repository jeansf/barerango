import * as THREE from 'three';
import { PIECE, PLAYER } from '../theme.ts';
import { fuse } from './kit.ts';
import { piece } from './pieces.ts';

/** Um peão em cena. `el` é o elemento da página sobre o qual ele aparece; `key` diz se ainda é o mesmo lugar. */
export interface Role {
  key: string;
  kind: number;
  seat: number;
  el: HTMLElement;
  /** O peão de quem está nesta tela gira sem parar. */
  mine?: boolean;
}

const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Giro em que o peão olha para a câmera, como nos retratos. */
const FRONT = 0.95;
const ENTER = 750;

let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;

function open() {
  if (studio) return studio;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight('#fff3e2', 2.7);
  sun.position.set(-1.6, 3.4, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.5, far: 9 });
  sun.shadow.normalBias = 0.01;
  sun.shadow.radius = 5;
  scene.add(sun, new THREE.HemisphereLight('#ffffff', '#b7a48e', 2));
  return (studio = { renderer, scene, camera: new THREE.PerspectiveCamera(20, 1, 0.1, 40) });
}

const models = new Map<string, THREE.Group>();
function model(kind: number, seat: number) {
  const key = `${kind}/${seat}`;
  let g = models.get(key);
  if (!g) {
    g = new THREE.Group().add(fuse(piece(kind, seat)));
    g.traverse((m) => (m.castShadow = m.receiveShadow = true));
    models.set(key, g);
  }
  return g;
}

/** Disco de nogueira com aro de latão; por cima, a cor de quem está nele. */
function disc(r: number, h: number, top: string) {
  const g = new THREE.Group();
  const put = (geo: THREE.BufferGeometry, color: string, y: number, metal = 0) => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: metal ? 0.35 : 0.6, metalness: metal }));
    m.position.y = y;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  put(new THREE.CylinderGeometry(r, r * 1.06, h, 56), '#6a3f24', -h / 2);
  put(new THREE.TorusGeometry(r, h * 0.13, 8, 64).rotateX(Math.PI / 2), '#e0b75f', -h * 0.12, 0.35);
  const face = put(new THREE.CylinderGeometry(r * 0.93, r * 0.93, 0.012, 56), top, 0);
  g.userData.face = face.material;
  return g;
}

/** Base da animação: uma tela que se mede pelo elemento que a contém e para sozinha quando sai da página. */
abstract class Show {
  readonly el = document.createElement('canvas');
  private raf = 0;
  protected abstract draw(now: number, w: number, h: number): void;

  constructor() {
    this.el.className = 'cast3d';
    this.el.setAttribute('aria-hidden', 'true');
  }

  protected run() {
    cancelAnimationFrame(this.raf);
    const step = (now: number) => {
      if (!this.el.isConnected) return;
      this.raf = requestAnimationFrame(step);
      const { offsetWidth: w, offsetHeight: h } = this.el;
      if (!w || !h) return;
      const { renderer } = open();
      const dpr = Math.min(2, devicePixelRatio);
      const [cw, ch] = [Math.round(w * dpr), Math.round(h * dpr)];
      renderer.setPixelRatio(dpr);
      const size = renderer.getSize(new THREE.Vector2());
      if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
      if (this.el.width !== cw || this.el.height !== ch) [this.el.width, this.el.height] = [cw, ch];
      renderer.setScissorTest(false);
      renderer.setClearColor('#000000', 0);
      renderer.clear();
      this.draw(STILL ? 0 : now, w, h);
      const c = this.el.getContext('2d')!;
      c.clearRect(0, 0, cw, ch);
      c.drawImage(renderer.domElement, 0, 0);
    };
    this.raf = requestAnimationFrame(step);
  }
}

/** Quica ao pousar. */
const drop = (k: number) => {
  if (k < 0.5) return 1 - (k / 0.5) ** 2;
  if (k < 0.8) return 0.16 * (1 - ((k - 0.65) / 0.15) ** 2);
  return k < 1 ? 0.04 * (1 - ((k - 0.9) / 0.1) ** 2) : 0;
};

/** Os lugares da sala: cada peão no seu pedestal. Quem chega cai do alto; quem troca de peão dá um giro. */
export class Lineup extends Show {
  private roles: Role[] = [];
  private since = new Map<string, { kind: number; from: number; fresh: boolean }>();
  private stand: THREE.Group | null = null;

  set(roles: Role[]) {
    const now = performance.now();
    const keep = new Map<string, { kind: number; from: number; fresh: boolean }>();
    let wait = 0;
    for (const r of roles) {
      const old = this.since.get(r.key);
      keep.set(r.key, !old ? { kind: r.kind, from: now + 130 * wait++, fresh: true } : old.kind !== r.kind ? { kind: r.kind, from: now, fresh: false } : old);
    }
    this.since = keep;
    this.roles = roles;
    this.run();
  }

  protected draw(now: number, _w: number, h: number) {
    const { renderer, scene, camera } = open();
    this.stand ??= disc(0.42, 0.13, '#ffffff');
    camera.fov = 20;
    camera.position.set(0, 1.55, 3.9);
    camera.lookAt(0, 0.27, 0);
    scene.add(this.stand);
    renderer.setScissorTest(true);
    this.roles.forEach((r, i) => {
      const { offsetWidth: ww, offsetHeight: hh } = r.el;
      let [x, y] = [0, 0];
      for (let e: HTMLElement | null = r.el; e && e !== this.el.offsetParent; e = e.offsetParent as HTMLElement | null) [x, y] = [x + e.offsetLeft, y + e.offsetTop];
      if (!ww || !hh) return;
      renderer.setViewport(x, h - y - hh, ww, hh);
      renderer.setScissor(x, h - y - hh, ww, hh);
      camera.aspect = ww / hh;
      camera.updateProjectionMatrix();
      const { from, fresh } = this.since.get(r.key)!;
      const k = STILL ? 1 : Math.min(1, Math.max(0, (now - from) / ENTER));
      const t = now / 1000;
      const g = model(r.kind, r.seat);
      const jump = r.mine ? Math.max(0, Math.sin(((t % 5) / 0.55) * Math.PI)) * Number(t % 5 < 0.55) * 0.13 : 0;
      g.position.set(0, 0.006 + (fresh ? drop(k) * 1.5 : Math.sin(k * Math.PI) * 0.3) + jump, 0);
      g.rotation.y = FRONT + (r.mine ? t * 0.8 : Math.sin(t * 0.7 + i * 1.9) * 0.45) + (fresh ? 0 : (1 - k) ** 2 * Math.PI * 2);
      g.visible = !fresh || STILL || now >= from;
      (this.stand!.userData.face as THREE.MeshStandardMaterial).color.set(PLAYER[r.seat]);
      scene.add(g);
      renderer.render(scene, camera);
      scene.remove(g);
    });
    scene.remove(this.stand);
  }
}

/** Quantos peões vão na mesa giratória, e o giro de um para o outro. */
const N = PIECE.length;
const STEP = (Math.PI * 2) / N;

/** Mesa giratória com todos os peões: o escolhido vem para a frente. */
export class Carousel extends Show {
  private at = 0;
  private angle = 0;
  private seat = 0;
  private last = 0;
  private table: THREE.Group | null = null;

  /** `now`: sem girar, para a primeira vez que aparece. */
  turn(kind: number, seat = 0, now = false) {
    this.seat = seat;
    // Pelo lado mais curto.
    const diff = ((((kind - this.at) % N) + N * 1.5) % N) - N / 2;
    this.at += diff;
    if (now) this.angle = this.at - 1.6;
    if (STILL) this.angle = this.at;
    this.run();
  }

  protected draw(now: number, w: number, h: number) {
    const { renderer, scene, camera } = open();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!STILL) this.angle += (this.at - this.angle) * (1 - Math.exp(-dt * 6));
    this.table ??= disc(1.42, 0.16, '#f3e6c6');
    camera.fov = 20;
    camera.aspect = w / h;
    // Cabe a mesa inteira na largura; em janela baixa, manda a altura.
    camera.position.set(0, 2.1, 5.6).setLength(Math.max(6, 10 / camera.aspect));
    camera.lookAt(0, 0.1, 0.15);
    camera.updateProjectionMatrix();
    renderer.setViewport(0, 0, w, h);
    this.table.rotation.y = -this.angle * STEP;
    scene.add(this.table);
    const t = now / 1000;
    const all = Array.from({ length: N }, (_, k) => {
      const g = model(k, this.seat);
      const a = (k - this.angle) * STEP;
      const front = Math.max(0, 1 - Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) / STEP);
      g.position.set(Math.sin(a) * 1.13, 0.006 + front * Math.abs(Math.sin(t * 2.4)) * 0.03, Math.cos(a) * 1.13);
      g.scale.setScalar(0.74 + front * 0.66);
      g.rotation.y = FRONT + a * 0.6 + front * Math.sin(t * 0.9) * 0.5;
      g.visible = true;
      scene.add(g);
      return g;
    });
    renderer.render(scene, camera);
    for (const g of all) {
      scene.remove(g);
      g.scale.setScalar(1);
    }
    scene.remove(this.table);
  }
}
