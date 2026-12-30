import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const mix = (a: string, b: string, t: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;

interface Pose {
  rx?: number;
  ry?: number;
  rz?: number;
  /** Escala; um número vale para os três eixos. */
  s?: number | [number, number, number];
}

const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
const shiny = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.45 });

/** Junta muitas formas pequenas, cada uma com a sua cor, num desenho só: maquetes ricas sem pesar. */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  private ox = 0;
  private oz = 0;
  private scale = 1;

  /** As próximas formas são relativas a este ponto do chão. */
  at(x: number, z: number, scale = 1) {
    this.ox = x;
    this.oz = z;
    this.scale = scale;
    return this;
  }

  add(source: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, { rx = 0, ry = 0, rz = 0, s = 1 }: Pose = {}) {
    const geo = source.index ? source.toNonIndexed() : source.clone();
    source.dispose();
    for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    const size = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), size);
    geo.applyMatrix4(new THREE.Matrix4().makeTranslation(this.ox, 0, this.oz).multiply(new THREE.Matrix4().makeScale(this.scale, this.scale, this.scale)).multiply(m));
    const c = new THREE.Color(color);
    const n = geo.attributes.position.count;
    const rgb = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) c.toArray(rgb, k * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.parts.push(geo);
    return this;
  }

  /** Caixa apoiada em `y`. */
  box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, pose?: Pose) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, pose);
  }
  /** Cilindro ou tronco de cone apoiado em `y`; `top` é o raio de cima. */
  rod(top: number, foot: number, h: number, color: string, x = 0, y = 0, z = 0, sides = 12, pose?: Pose) {
    return this.add(new THREE.CylinderGeometry(top, foot, h, sides), color, x, y + h / 2, z, pose);
  }
  ball(r: number, color: string, x = 0, y = 0, z = 0, pose?: Pose) {
    return this.add(new THREE.SphereGeometry(r, 14, 10), color, x, y, z, pose);
  }
  /** Telhado de duas águas, com a cumeeira ao longo de x. */
  gable(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, pose?: Pose) {
    const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
    return this.add(geo, color, x, y, z, pose);
  }
  /** Telhado de quatro águas. */
  hip(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0) {
    const geo = new THREE.CylinderGeometry(0.3, 1, 1, 4, 1).rotateY(Math.PI / 4).scale(w * Math.SQRT1_2, h, d * Math.SQRT1_2);
    return this.add(geo.toNonIndexed(), color, x, y + h / 2, z);
  }

  get empty() {
    return !this.parts.length;
  }

  build(metal = false): THREE.Mesh {
    const geo = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    const m = new THREE.Mesh(geo, metal ? shiny : matte);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

/** Funde as malhas paradas de um grupo, uma por material: o desenho é o mesmo, com muito menos chamadas à placa de vídeo. */
export function fuse<T extends THREE.Object3D>(root: T): T {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const sets = new Map<string, THREE.Mesh[]>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || (o as THREE.Object3D) === root || o instanceof THREE.InstancedMesh || Array.isArray(o.material) || !o.visible) return;
    const key = `${o.material.uuid}/${o.castShadow}/${o.receiveShadow}`;
    sets.set(key, [...(sets.get(key) ?? []), o]);
  });
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    const [first] = list;
    const mapped = Object.values(first.material as THREE.Material).some((v) => v instanceof THREE.Texture);
    const keep = ['position', 'normal', ...(mapped ? ['uv'] : []), ...((first.material as THREE.MeshStandardMaterial).vertexColors ? ['color'] : [])];
    const parts = list.map((m) => {
      const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(geo.attributes)) if (!keep.includes(name)) geo.deleteAttribute(name);
      const pose = inverse.clone().multiply(m.matrixWorld);
      geo.applyMatrix4(pose);
      // Peça espelhada: a ordem dos vértices também inverte.
      if (pose.determinant() < 0) for (const a of Object.values(geo.attributes) as THREE.BufferAttribute[]) {
        for (let k = 0; k < a.count; k += 3) for (let c = 0; c < a.itemSize; c++) {
          const v = a.getComponent(k + 1, c);
          a.setComponent(k + 1, c, a.getComponent(k + 2, c));
          a.setComponent(k + 2, c, v);
        }
      }
      return geo;
    });
    const all = new THREE.Mesh(mergeGeometries(parts), first.material);
    all.castShadow = first.castShadow;
    all.receiveShadow = first.receiveShadow;
    all.renderOrder = first.renderOrder;
    for (const m of list) m.removeFromParent();
    root.add(all);
  }
  return root;
}

const GREEN = ['#5d8a3f', '#6f9a48', '#4c7a3b'];
export function tree(k: Kit, x: number, z: number, s: number, kind: 'verde' | 'ipe' | 'rosa' | 'palmeira' = 'verde', seed = 0) {
  if (kind === 'palmeira') {
    k.rod(0.012 * s, 0.02 * s, 0.36 * s, '#a08460', x, 0, z, 7);
    for (let n = 0; n < 7; n++) k.add(new THREE.ConeGeometry(0.03, 0.2, 4).translate(0, 0.1, 0), n % 2 ? '#4c8a3f' : '#5f9c49', x, 0.35 * s, z, { ry: (n * Math.PI * 2) / 7, rx: 1.75, s: [s, s, s * 0.35] });
    k.ball(0.02 * s, '#7a5a32', x, 0.35 * s, z);
    return;
  }
  const [a, b] = kind === 'ipe' ? ['#f0b81e', '#ffd04a'] : kind === 'rosa' ? ['#d1619b', '#e58ab8'] : [GREEN[seed % 3], GREEN[(seed + 1) % 3]];
  k.rod(0.012 * s, 0.02 * s, 0.17 * s, '#75502f', x, 0, z, 7);
  k.add(new THREE.IcosahedronGeometry(0.1 * s, 1), a, x, 0.23 * s, z);
  k.add(new THREE.IcosahedronGeometry(0.075 * s, 1), b, x + 0.06 * s, 0.28 * s, z + 0.035 * s);
  k.add(new THREE.IcosahedronGeometry(0.065 * s, 1), b, x - 0.06 * s, 0.2 * s, z + 0.05 * s);
}
export const bush = (k: Kit, x: number, z: number, s = 1, seed = 0) => {
  k.add(new THREE.IcosahedronGeometry(0.045 * s, 1), GREEN[seed % 3], x, 0.035 * s, z);
  k.add(new THREE.IcosahedronGeometry(0.034 * s, 1), GREEN[(seed + 1) % 3], x + 0.05 * s, 0.028 * s, z + 0.012);
};
