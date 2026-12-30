import * as THREE from 'three';

/** Onde fica um montinho: a posição na mesa, a câmera que o vê e o pedaço da tela que ele ocupa. */
export interface Spot {
  matrix: THREE.Matrix4;
  camera: THREE.PerspectiveCamera;
  rect: { x: number; y: number; w: number; h: number };
  /** A fila se encosta no fim, e não no começo. */
  end?: boolean;
}

const LONG = 1;
const SHORT = 65 / 140;
/** Bem mais grossa que uma cédula de verdade, para dar para contar as bordas. */
const THICK = 0.062;
/** Distância entre montes, em larguras de cédula, e quantos cabem na fila. */
export const PITCH = 1.07;
export const COLUMNS = 6;
const FALL = 330;

let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; pile: THREE.Group; sun: THREE.DirectionalLight } | null = null;
const shapes: THREE.BufferGeometry[] = [];
const skins = new Map<number, THREE.Material[]>();

/** Cédula com espessura e um pouco amassada; cada forma se curva de um jeito. */
function shape(i: number) {
  return (shapes[i % 4] ??= (() => {
    const g = new THREE.BoxGeometry(LONG, THICK, SHORT, 12, 1, 4);
    const p = g.attributes.position;
    const k = i % 4;
    for (let v = 0; v < p.count; v++) {
      const [x, z] = [p.getX(v), p.getZ(v)];
      const curl = [x * x * 0.16, Math.max(0, x) ** 2 * 0.3, Math.max(0, -x - z * 0.6) ** 2 * 0.34, Math.sin(x * 5) * 0.012 + 0.012][k] * 0.35;
      p.setY(v, p.getY(v) + curl);
    }
    g.computeVertexNormals();
    return g;
  })());
}

function skin(worth: number, face: HTMLImageElement) {
  let m = skins.get(worth);
  if (!m) {
    const map = new THREE.Texture(face);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.needsUpdate = true;
    const top = new THREE.MeshStandardMaterial({ map, roughness: 0.85 });
    const edge = new THREE.MeshStandardMaterial({ color: '#cbbf9f', roughness: 1 });
    skins.set(worth, (m = [edge, edge, top, edge, edge, edge]));
  }
  return m;
}

function open() {
  if (studio) return studio;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  const pile = new THREE.Group();
  pile.matrixAutoUpdate = false;
  const sun = new THREE.DirectionalLight('#fff3e2', 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.002;
  sun.shadow.normalBias = 0.01;
  scene.add(pile, sun, sun.target, new THREE.HemisphereLight('#ffffff', '#c9b594', 1.7));
  return (studio = { renderer, scene, pile, sun });
}

/** O dinheiro de um jogador: cédulas em 3D, um monte arrumado para cada valor, lado a lado, da maior para a menor. */
export class Heap {
  readonly el = document.createElement('canvas');
  private list: number[] = [];
  private spot: Spot | null = null;
  private raf = 0;

  private faces: Map<number, HTMLImageElement>;

  constructor(faces: Map<number, HTMLImageElement>) {
    this.faces = faces;
    this.el.className = 'heap';
  }

  place(spot: Spot) {
    this.spot = spot;
    const { x, y, w, h } = spot.rect;
    Object.assign(this.el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    this.paint();
  }

  /** Troca as cédulas; as que chegam caem no monte. */
  set(list: number[]) {
    if (list.join() === this.list.join()) return;
    let same = 0;
    while (same < list.length && list[same] === this.list[same]) same++;
    const news = list.length > same && this.list.length > 0;
    this.list = list;
    cancelAnimationFrame(this.raf);
    if (!news || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return this.paint();
    const t0 = performance.now();
    const step = () => {
      const t = performance.now() - t0;
      this.paint(same, t);
      if (t < FALL + (list.length - same) * 40) this.raf = requestAnimationFrame(step);
    };
    step();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }

  private paint(from = this.list.length, t = 0) {
    if (!this.spot) return;
    const { renderer, scene, pile, sun } = open();
    const { matrix, camera, rect } = this.spot;
    pile.clear();
    let [column, level] = [-1, 0];
    // Encostada no fim, a fila termina embaixo do retrato em vez de começar nele.
    const start = this.spot.end ? (COLUMNS - new Set(this.list).size) * PITCH : 0;
    this.list.forEach((worth, i) => {
      if (worth !== this.list[i - 1]) [column, level] = [column + 1, 0];
      const o = new THREE.Mesh(shape(i), skin(worth, this.faces.get(worth)!));
      const k = i < from ? 1 : Math.min(1, Math.max(0, (t - (i - from) * 40) / FALL));
      if (!k) return;
      // Empilhadas com capricho, mas à mão: uma folga mínima entre elas.
      const a = Math.sin(i * 12.9);
      o.position.set(start + column * PITCH + a * 0.016, THICK / 2 + level * THICK * 1.08 + (1 - k * k) * 0.9, Math.sin(i * 7.7 + 1) * 0.014);
      o.rotation.y = a * 0.035 + (1 - k) * 0.8;
      level++;
      o.castShadow = o.receiveShadow = true;
      pile.add(o);
    });
    const floor = new THREE.Mesh(FLOOR, SHADE);
    floor.receiveShadow = true;
    pile.add(floor);
    pile.matrix.copy(matrix);
    pile.matrixWorldNeedsUpdate = true;
    const at = new THREE.Vector3().setFromMatrixPosition(matrix);
    const size = matrix.getMaxScaleOnAxis();
    sun.position.copy(at).add(new THREE.Vector3(-0.35, 2.4, 0.25).multiplyScalar(size * 4));
    sun.target.position.copy(at);
    Object.assign(sun.shadow.camera, { left: -size * 7, right: size * 7, top: size * 7, bottom: -size * 7, near: 0.1 * size, far: 24 * size });
    sun.shadow.camera.updateProjectionMatrix();
    const dpr = Math.min(3, devicePixelRatio);
    const [w, h] = [Math.round(rect.w * dpr), Math.round(rect.h * dpr)];
    renderer.setSize(w, h, false);
    renderer.render(scene, camera);
    this.el.width = w;
    this.el.height = h;
    this.el.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
  }
}

const FLOOR = new THREE.PlaneGeometry(14, 4).rotateX(-Math.PI / 2);
const SHADE = new THREE.ShadowMaterial({ opacity: 0.38 });

/** Fila num cartão que não está deitado na mesa: vista de frente e um pouco de cima. `w` é a largura da cédula, em pixels. */
export function facing(rect: Spot['rect'], w: number, end: boolean): Spot {
  const camera = new THREE.PerspectiveCamera(8, rect.w / rect.h, 0.1, 200);
  const far = rect.h / w / (2 * Math.tan((4 * Math.PI) / 180));
  // Os montes nascem perto da borda de baixo e crescem para cima.
  const aim = new THREE.Vector3(((COLUMNS - 1) * PITCH) / 2, rect.h / w / 2 - 0.3, 0);
  camera.position.set(0, 1.1, 1).setLength(far).add(aim);
  camera.lookAt(aim);
  camera.updateMatrixWorld();
  return { matrix: new THREE.Matrix4(), camera, rect, end };
}
