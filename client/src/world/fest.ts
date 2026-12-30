import * as THREE from 'three';
import { screen, TOP } from './layout.ts';

/** Festa no estádio: refletores varrendo o céu, foguetes que abrem sobre o tabuleiro e papel picado. */
const COLORS = ['#ffd21f', '#38d46a', '#5aa9ff', '#ffffff', '#ff6a3d', '#ff5fae'];
const RISE = 0.5;
const BLOOM = 1.35;
const SPARKS = 130;
const PAPER = 190;

const UP = new THREE.Vector3(0, 1, 0);

interface Rocket { from: THREE.Vector3; to: THREE.Vector3; at: number; tint: THREE.Color[]; dirs: THREE.Vector3[]; fired: boolean; open: boolean }

const dots: THREE.CanvasTexture[] = [];
/** Ponto de luz; `crisp` tem a borda firme, para se ler sobre fundo claro. */
function spark(crisp = false) {
  if (dots[+crisp]) return dots[+crisp];
  const el = document.createElement('canvas');
  el.width = el.height = 64;
  const c = el.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(crisp ? 0.75 : 0.35, `rgba(255,255,255,${crisp ? 1 : 0.75})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return (dots[+crisp] = new THREE.CanvasTexture(el));
}

const SMALL = ['#ffb400', '#e5402f', '#2f86d8', '#1fa35a', '#f0569b'];
/** Raios de cada foguete e pontos em cada raio, do mais aberto ao rastro. */
const RAYS = 16;
const TAIL = 4;
const EACH = RAYS * TAIL;
const EVERY = 5.4;

/**
 * Foguetinhos sobre a sede da Copa, um de cada vez e com pausa entre as rodadas.
 * De dia a soma de luz some no tabuleiro claro: aqui as faíscas têm cor cheia e transparência.
 */
export function salute() {
  const shots = [[-0.22, 0.98, 0.1], [0.2, 1.12, 1], [-0.02, 1.26, 1.9]].map(([x, y, at], n) => ({
    x, y, at, z: -0.55,
    dirs: Array.from({ length: RAYS }, (_, i) => new THREE.Vector3().randomDirection().multiplyScalar(i % 4 ? 0.34 : 0.2)),
    n,
  }));
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(shots.length * EACH * 3), 3);
  const col = new THREE.BufferAttribute(new Float32Array(shots.length * EACH * 4), 4);
  geo.setAttribute('position', pos);
  geo.setAttribute('color', col);
  const g = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.24, map: spark(true), vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
  g.frustumCulled = false;
  const tint = new THREE.Color();
  g.userData.tick = (t: number) => {
    const turn = Math.floor(t / EVERY);
    for (const s of shots) {
      const age = (t % EVERY) - s.at;
      const late = age - 0.55;
      for (let i = 0; i < EACH; i++) {
        const at = s.n * EACH + i;
        let show = 0;
        if (age > 0 && late <= 0 && i < 6) {
          const k = Math.max(0, age / 0.55 - i * 0.05);
          pos.setXYZ(at, s.x, 0.45 + (s.y - 0.45) * (1 - (1 - k) ** 2), s.z);
          show = 0.8 * (1 - i / 6);
        } else if (late > 0 && late < 1.2) {
          const k = late / 1.2;
          const back = i % TAIL;
          const out = 1 - (1 - Math.max(0, k - back * 0.045)) ** 3;
          const d = s.dirs[Math.floor(i / TAIL)];
          pos.setXYZ(at, s.x + d.x * out, s.y + d.y * out - k * k * 0.12, s.z + d.z * out);
          show = (1 - back * 0.2) * Math.min(1, (1 - k) * 2.2);
        }
        tint.set(SMALL[(turn + s.n * 2 + (Math.floor(i / TAIL) % 3 ? 0 : 1)) % SMALL.length]);
        col.setXYZW(at, tint.r, tint.g, tint.b, show);
      }
    }
    pos.needsUpdate = col.needsUpdate = true;
  };
  return g;
}

export class Fest {
  readonly group = new THREE.Group();
  /** Um foguete subiu ou abriu. */
  onShot: (open: boolean) => void = () => {};
  private rockets: Rocket[];
  private points: THREE.Points;
  private beams: THREE.Group[];
  private paper: THREE.InstancedMesh;
  private bits: { x: number; z: number; at: number; v: number; spin: number }[];

  /** `home`: onde fica o estádio. `color`: a cor de quem chegou. `secs`: quanto dura. */
  constructor(home: THREE.Vector3, color: string, secs: number) {
    const palette = [...COLORS, color, color];
    this.rockets = Array.from({ length: 12 }, (_, n) => {
      // Do fundo do tabuleiro ao meio, alternando os lados.
      const u = (n % 2 ? 1 : -1) * (0.5 + Math.random() * 4.2);
      const [x, z] = screen(u, -5.2 + Math.random() * 4.6 + Math.abs(u) * 0.45);
      const tints = [palette[n % palette.length], palette[(n * 3 + 1) % palette.length]].map((c) => new THREE.Color(c));
      return {
        from: home.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.3, (Math.random() - 0.5) * 0.5)),
        to: new THREE.Vector3(x, TOP + 1.3 + Math.random() * 1.2, z),
        at: 0.25 + (n / 12) * (secs - 0.6 - RISE - BLOOM),
        tint: tints,
        dirs: Array.from({ length: SPARKS }, (_, i) => new THREE.Vector3().randomDirection().multiplyScalar((i % 3 ? 2.1 : 1.05) * (0.92 + Math.random() * 0.16))),
        fired: false,
        open: false,
      };
    });
    const geo = new THREE.BufferGeometry();
    const n = this.rockets.length * SPARKS;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    // O tamanho dos pontos não leva em conta a lente fechada da câmera: 1.5 aqui dá uns 0.2 na mesa.
    // Cor preta some na soma de luz: serve de apagado, sem precisar de transparência.
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.5, map: spark(), vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
    this.points.frustumCulled = false;

    const cone = new THREE.ConeGeometry(0.75, 8, 28, 10, true).translate(0, -4, 0).rotateX(Math.PI);
    const fade = new Float32Array(cone.attributes.position.count * 3);
    for (let i = 0; i < cone.attributes.position.count; i++) fade.fill(Math.max(0, 1 - cone.attributes.position.getY(i) / 8) ** 2 * 0.36, i * 3, i * 3 + 3);
    cone.setAttribute('color', new THREE.BufferAttribute(fade, 3));
    const light = new THREE.MeshBasicMaterial({ color: '#fff3c4', vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.beams = [0, 1, 2, 3].map((k) => {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      const g = new THREE.Group().add(new THREE.Mesh(cone, light));
      g.position.set(home.x + Math.cos(a) * 0.75, home.y + 0.7, home.z + Math.sin(a) * 0.75);
      return g;
    });

    this.paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.11, 0.07), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), PAPER);
    this.paper.frustumCulled = false;
    this.bits = Array.from({ length: PAPER }, (_, i) => {
      this.paper.setColorAt(i, new THREE.Color(palette[i % palette.length]));
      const [x, z] = screen((Math.random() - 0.5) * 11, (Math.random() - 0.5) * 10);
      return { x, z, at: 0.5 + Math.random() * (secs - 2.4), v: 2.2 + Math.random() * 1.2, spin: Math.random() * 9 };
    });
    this.group.add(this.points, this.paper, ...this.beams);
    this.update(0, 0);
  }

  /** `t` em segundos; `glow` de 0 a 1 é a força dos refletores. */
  update(t: number, glow: number) {
    const pos = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.points.geometry.attributes.color as THREE.BufferAttribute;
    this.rockets.forEach((r, n) => {
      const age = t - r.at;
      const late = age - RISE;
      if (age > 0 && !r.fired) this.onShot(!(r.fired = true));
      if (late > 0 && !r.open) this.onShot((r.open = true));
      for (let i = 0; i < SPARKS; i++) {
        const at = n * SPARKS + i;
        let light = 0;
        if (age > 0 && late <= 0 && i < 10) {
          // Rastro da subida
          const k = Math.max(0, age / RISE - i * 0.035);
          const e = 1 - (1 - k) ** 2;
          pos.setXYZ(at, r.from.x + (r.to.x - r.from.x) * e, r.from.y + (r.to.y - r.from.y) * e, r.from.z + (r.to.z - r.from.z) * e);
          light = 1 - i / 10;
        } else if (late > 0 && late < BLOOM) {
          const k = late / BLOOM;
          const out = 1 - (1 - k) ** 3;
          const d = r.dirs[i];
          pos.setXYZ(at, r.to.x + d.x * out, r.to.y + d.y * out - k * k * 0.75, r.to.z + d.z * out);
          light = 1.35 * (1 - k) ** 0.9 * (k > 0.45 ? 0.55 + 0.45 * Math.sin(t * 45 + i * 2.4) : 1);
        }
        const c = r.tint[i % 3 ? 0 : 1];
        col.setXYZ(at, c.r * light, c.g * light, c.b * light);
      }
    });
    pos.needsUpdate = col.needsUpdate = true;

    this.beams.forEach((b, k) => {
      // Varrem por cima do tabuleiro, do estádio para o meio.
      const side = Math.sin(t * 1.5 + k * 1.57) * 0.75;
      b.quaternion.setFromUnitVectors(UP, new THREE.Vector3(0.6 + side, 0.42 + 0.12 * Math.cos(t * 1.9 + k), 0.6 - side).normalize());
      b.scale.setScalar(Math.max(0.001, glow));
    });

    const o = new THREE.Object3D();
    this.bits.forEach((b, i) => {
      const age = t - b.at;
      const y = TOP + 4.6 - age * b.v;
      const on = age > 0 && y > TOP;
      o.position.set(b.x + Math.sin(age * 2.6 + b.spin) * 0.22, on ? y : -5, b.z + Math.cos(age * 2.1 + b.spin) * 0.22);
      o.rotation.set(age * 5 + b.spin, age * 3, b.spin);
      o.scale.setScalar(on ? 1 : 0.001);
      o.updateMatrix();
      this.paper.setMatrixAt(i, o.matrix);
    });
    this.paper.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const m of [this.points, this.paper, this.beams[0].children[0] as THREE.Mesh]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.paper.dispose();
  }
}
