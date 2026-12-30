import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Engine } from '../../../shared/engine.ts';
import { INK } from '../theme.ts';
import { Kit } from './kit.ts';
import { TOP } from './layout.ts';

/** O menor copo tem escala 0,85: os dados encolhem junto para nunca atravessar a parede. */
const SMALLEST = 0.85;
const SIZE = 0.34 * SMALLEST;
/** Altura do copo e tempo que ele leva até o ponto do lançamento, em segundos. */
const CUP = 1.2;
/** Raio da esfera que contém um dado, com as quinas arredondadas, na escala do copo. */
const BALL = (SIZE / SMALLEST) * 0.81;
const FLOOR = 0.06;
/** Raio de dentro do copo numa altura dele. */
const inner = (y: number) => 0.44 + (y / CUP) * 0.06;
const REACH = 0.42;
/** Valor de cada face, na ordem +x, -x, +y, -y, +z, -z (a mesma do motor). */
const VALUES = [1, 6, 2, 5, 3, 4];
const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((a) => new THREE.Vector3(...(a as [number, number, number])));

const SPOTS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function faceMaterial(value: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#fdfdfb';
  x.fillRect(0, 0, 128, 128);
  x.fillStyle = value === 1 ? '#c8371f' : INK;
  for (const [a, b] of SPOTS[value]) {
    x.beginPath();
    x.arc(64 + a * 30, 64 + b * 30, value === 1 ? 17 : 11.5, 0, 7);
    x.fill();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.3 });
}

/** Copo de couro aberto em cima, com o forro na cor de quem vai jogar. */
function buildCup(lining: THREE.MeshStandardMaterial) {
  const g = new THREE.Group();
  const add = (pts: [number, number][], paint: string | THREE.Material, roughness = 0.5) => {
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 44), typeof paint === 'string' ? new THREE.MeshStandardMaterial({ color: paint, roughness, side: THREE.DoubleSide }) : paint);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  add([[0, 0], [0.45, 0], [0.47, 0.03], [0.535, CUP - 0.03], [0.54, CUP], [0.51, CUP + 0.01]], '#7c4526', 0.5);
  add([[0.51, CUP + 0.01], [inner(CUP), CUP - 0.02], [inner(0), FLOOR], [0, FLOOR]], lining);
  // Costura: dois anéis de pontos e uma emenda de alto a baixo.
  const stitch = new Kit();
  const out = (y: number) => 0.47 + (y / CUP) * 0.066;
  for (const y of [0.09, CUP - 0.12]) {
    for (let n = 0; n < 34; n++) {
      const a = (n * Math.PI * 2) / 34;
      stitch.box(0.05, 0.014, 0.012, '#f0dcb4', Math.sin(a) * (out(y) + 0.002), y, Math.cos(a) * (out(y) + 0.002), { ry: a });
    }
  }
  for (let y = 0.17; y < CUP - 0.18; y += 0.075) {
    for (const [d, tilt] of [[-0.045, 0.5], [0.045, -0.5]]) {
      const a = Math.PI / 4 + 0.35 + d / 0.5;
      stitch.box(0.012, 0.05, 0.012, '#f0dcb4', Math.sin(a) * (out(y) + 0.002), y, Math.cos(a) * (out(y) + 0.002), { ry: a, rz: tilt });
    }
  }
  add([[0.528, CUP - 0.045], [0.556, CUP - 0.03], [0.556, CUP + 0.004], [0.53, CUP + 0.018]], '#5a2f19', 0.5);
  g.add(stitch.build());
  return g;
}

export class Dice {
  knock = () => {};
  readonly group = new THREE.Group();
  readonly lining = new THREE.MeshStandardMaterial({ color: '#1f5a4b', roughness: 0.95, side: THREE.DoubleSide });
  readonly cup = buildCup(this.lining);
  /** Lugar do copo na mesa. */
  readonly rest = new THREE.Vector3();
  size = 1;
  private engine: Engine;
  /** Cada dado como uma bola solta, em coordenadas do copo. */
  private balls = [0, 1].map((i) => ({ p: new THREE.Vector3(i ? 0.1 : -0.1, FLOOR + BALL + i * BALL * 2, 0), v: new THREE.Vector3() }));
  private drag = new THREE.Vector3();
  private clack = 0;
  private last = new THREE.Vector3();
  private dice: THREE.Mesh[];
  private run: { data: Float32Array; fix: THREE.Quaternion[]; t: number; from: THREE.Vector3; lead: number; mouth: THREE.Vector3; done: () => void; knock: () => void } | null = null;

  constructor(engine: Engine) {
    this.engine = engine;
    const mats = VALUES.map(faceMaterial);
    const geo = new RoundedBoxGeometry(1, 1, 1, 4, 0.12);
    this.dice = [0, 1].map((i) => {
      const m = new THREE.Mesh(geo, mats);
      m.castShadow = true;
      m.receiveShadow = true;
      m.position.set(i ? 2 : 0.6, 0.5, i ? 0.6 : 2);
      this.group.add(m);
      return m;
    });
    this.group.scale.setScalar(SIZE);
    this.group.position.y = TOP;
    this.show([3, 4]);
  }

  /**
   * Copo na mão. `t` conta desde que foi solto, à espera do sorteio do servidor;
   * `back` guarda onde os dados estavam, para o caso de desistência.
   */
  private hold: { to: THREE.Vector3; speed: THREE.Vector3; energy: number; back: THREE.Vector3[] } | null = null;

  place(x: number, z: number, size: number) {
    this.rest.set(x, 0, z);
    this.size = size;
    this.cup.scale.setScalar(size);
    if (!this.hold && !this.run) this.cup.position.copy(this.rest);
  }

  grab() {
    if (this.run) this.finish();
    this.hold = { to: this.rest.clone().setY(1), speed: new THREE.Vector3(), energy: 0.3, back: this.dice.map((d) => d.position.clone()) };
  }

  /** Leva o copo até o ponto da mesa sob o ponteiro. */
  aim(x: number, z: number) {
    this.hold?.to.set(Math.max(-9, Math.min(9, x)), 1, Math.max(-9, Math.min(9, z)));
  }

  /** Os dados estão na mão ou no ar. */
  get moving() {
    return !!this.hold || !!this.run;
  }

  /** Devolve o copo à mesa sem lançar. */
  cancel() {
    if (!this.hold) return;
    this.dice.forEach((d, i) => d.position.copy(this.hold!.back[i]));
    this.hold = null;
  }

  /** Coloca os dados parados, já com os valores. */
  show(values: [number, number]) {
    if (this.run || this.hold) return;
    this.dice.forEach((d, i) => {
      if (values[i]) d.quaternion.setFromUnitVectors(AXES[VALUES.indexOf(values[i])], AXES[2]);
    });
  }

  /** O copo vai até o ponto de partida, vira, e os dados seguem a trajetória calculada pelo motor. */
  roll(values: [number, number], seed: number, knock: () => void): Promise<void> {
    this.run?.done();
    const held = !!this.hold;
    this.hold = null;
    const data = this.engine.dice(seed);
    // Gira a numeração para que a face que vai parar em cima mostre o valor sorteado.
    const fix = values.map((v, i) => new THREE.Quaternion().setFromUnitVectors(AXES[VALUES.indexOf(v)], AXES[data[1 + i]]));
    const mouth = new THREE.Vector3((data[3] + data[10]) / 2, (data[4] + data[11]) / 2, (data[5] + data[12]) / 2).multiplyScalar(SIZE);
    mouth.y += TOP;
    return new Promise((done) => (this.run = { data, fix, t: held ? -REACH * 0.6 : -REACH, from: this.cup.position.clone(), lead: held ? REACH * 0.6 : REACH, mouth, done, knock }));
  }

  /**
   * Dados soltos dentro do copo. O empurrão é o contrário da aceleração da mão; as paredes, o fundo,
   * a boca e o outro dado sempre corrigem a posição, então nada atravessa o couro.
   */
  private rattle(energy: number, dt: number) {
    const [a, b] = this.balls;
    const push = this.drag.clone().multiplyScalar(-0.35);
    push.y -= 14;
    const steps = 4;
    const h = Math.min(dt, 0.05) / steps;
    let hit = 0;
    const gap = new THREE.Vector3();
    for (let n = 0; n < steps; n++) {
      for (const o of this.balls) {
        o.v.addScaledVector(push, h);
        o.v.x += (Math.random() - 0.5) * 3.4 * energy;
        o.v.y += Math.random() * 1.5 * energy;
        o.v.z += (Math.random() - 0.5) * 3.4 * energy;
        o.v.clampLength(0, 7);
        o.p.addScaledVector(o.v, h);
      }
      // Duas passadas bastam para acomodar parede e vizinho ao mesmo tempo.
      for (let pass = 0; pass < 3; pass++) {
        gap.subVectors(b.p, a.p);
        const d = gap.length() || 1e-3;
        if (d < BALL * 2) {
          gap.divideScalar(d);
          a.p.addScaledVector(gap, (d - BALL * 2) / 2);
          b.p.addScaledVector(gap, (BALL * 2 - d) / 2);
          const rel = b.v.clone().sub(a.v).dot(gap);
          if (rel < 0) {
            hit = Math.max(hit, -rel);
            a.v.addScaledVector(gap, rel * 0.8);
            b.v.addScaledVector(gap, -rel * 0.8);
          }
        }
        for (const o of this.balls) {
          const [lo, hi] = [FLOOR + BALL, CUP + BALL * 0.35];
          if (o.p.y < lo || o.p.y > hi) {
            hit = Math.max(hit, Math.abs(o.v.y));
            o.v.y *= -0.45;
            o.p.y = Math.min(hi, Math.max(lo, o.p.y));
          }
          const room = inner(Math.min(o.p.y, CUP)) - BALL;
          const r = Math.hypot(o.p.x, o.p.z);
          if (r > room) {
            const [nx, nz] = [o.p.x / r, o.p.z / r];
            const out = o.v.x * nx + o.v.z * nz;
            if (out > 0) {
              hit = Math.max(hit, out);
              o.v.x -= out * 1.5 * nx;
              o.v.z -= out * 1.5 * nz;
            }
            o.p.x = nx * room;
            o.p.z = nz * room;
          }
        }
      }
    }
    this.clack -= dt;
    if (hit > 1.6 && this.clack < 0) {
      this.clack = 0.055 + Math.random() * 0.03;
      this.knock();
    }
    this.cup.updateMatrixWorld();
    this.dice.forEach((d, i) => {
      const o = this.balls[i];
      d.position.copy(this.cup.localToWorld(o.p.clone()).sub(this.group.position).divideScalar(SIZE));
      const turn = o.v.length() * dt * 2.4;
      if (turn > 0.001) d.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(o.v.z, o.v.x, -o.v.x).normalize(), turn));
    });
  }

  private carry(h: NonNullable<Dice['hold']>, dt: number) {
    const before = this.cup.position.clone();
    this.cup.position.lerp(h.to, 1 - Math.exp(-dt * 22));
    const speed = this.cup.position.clone().sub(before).divideScalar(Math.max(dt, 0.001));
    // A batida vem da mudança de direção, como num copo de verdade.
    const jolt = speed.distanceTo(h.speed);
    h.speed.copy(speed);
    h.energy = Math.min(1, Math.max(0, h.energy - dt * 2.2) + jolt * 0.012);
    this.drag.copy(speed).sub(this.last).divideScalar(Math.max(dt, 0.001)).clampLength(0, 90);
    this.last.copy(speed);
    const lean = (v: number) => Math.max(-0.55, Math.min(0.55, v * 0.035));
    const k = 1 - Math.exp(-dt * 14);
    this.cup.rotation.x += (lean(speed.z) - this.cup.rotation.x) * k;
    this.cup.rotation.z += (-lean(speed.x) - this.cup.rotation.z) * k;
    this.rattle(h.energy, dt);
  }

  /** Copo durante o lançamento: chega, vira e volta para a mesa. */
  private pour(r: NonNullable<Dice['run']>) {
    const soft = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };
    const come = soft(1 + r.t / r.lead);
    // Termina de virar antes de os dados saírem pela boca.
    const tip = soft((r.t + 0.2) / 0.2);
    const go = soft((r.t - 0.4) / 0.6);
    const angle = -1.95 * tip * (1 - go);
    const len = CUP * this.size;
    // A base recua enquanto o copo vira, para a boca ficar sobre os dados.
    const at = r.mouth.clone().add(new THREE.Vector3(0, -Math.cos(angle) * len * 0.8, -Math.sin(angle) * len * 0.8 + 0.1));
    this.cup.position.lerpVectors(r.from, at, come).lerp(this.rest, go);
    this.cup.position.y += Math.sin(go * Math.PI) * 0.6;
    this.cup.rotation.set(angle, 0, Math.sin(r.t * 40) * 0.12 * (1 - tip));
  }

  finish() {
    this.cancel();
    if (this.run) this.run.t = Infinity;
    this.update(0);
  }

  update(dt: number) {
    if (this.hold) return this.carry(this.hold, dt);
    const r = this.run;
    if (!r) {
      const k = 1 - Math.exp(-dt * 10);
      this.cup.position.lerp(this.rest, k);
      this.cup.rotation.set(this.cup.rotation.x * (1 - k), 0, this.cup.rotation.z * (1 - k));
      return;
    }
    const before = Math.max(0, Math.floor(r.t * 60));
    r.t += dt;
    if (Number.isFinite(r.t)) this.pour(r);
    if (r.t < 0) {
      this.drag.set(0, 0, 0);
      return this.rattle(r.t < -0.2 ? 0.7 : 0.1, dt);
    }
    const last = r.data[0] - 1;
    const f = Math.min(last, Math.floor(r.t * 60));
    this.dice.forEach((d, i) => {
      const o = 3 + f * 14 + i * 7;
      const [x, y, z, a, b, c, w] = r.data.subarray(o, o + 7);
      // Os primeiros quadros emendam a saída do copo com a trajetória.
      d.position.lerp(new THREE.Vector3(x, y, z), Math.min(1, r.t / 0.1 + 0.2));
      d.quaternion.set(a, b, c, w).multiply(r.fix[i]);
      // Batida: a queda virou subida entre dois quadros.
      const v = (k: number) => r.data[3 + k * 14 + i * 7 + 1];
      for (let k = Math.max(before, 1); k < f; k++) {
        if (v(k) < v(k - 1) - 0.03 && v(k + 1) >= v(k)) r.knock();
      }
    });
    if (f >= last) {
      this.run = null;
      r.done();
    }
  }
}
