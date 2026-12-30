//! Simulação física dos dois dados: corpos rígidos cúbicos com contato por impulso.
//! O resultado do lance é sorteado pelas regras; aqui só se gera a trajetória. O cliente
//! gira a numeração de cada dado para que a face que parou em cima mostre o valor sorteado.

type V = [f32; 3];
type Q = [f32; 4];

const H: f32 = 0.5; // meia aresta
const STEP: f32 = 1.0 / 240.0;
const SUB: usize = 4;
const MAX_FRAMES: usize = 260;
const WALL: f32 = 3.9;
/// Quadros de assentamento em que o dado termina de alinhar a face com a mesa.
const SETTLE: usize = 8;

pub const HEADER: usize = 3;
pub const STRIDE: usize = 14;

fn add(a: V, b: V) -> V { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
fn sub(a: V, b: V) -> V { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn mul(a: V, s: f32) -> V { [a[0] * s, a[1] * s, a[2] * s] }
fn dot(a: V, b: V) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn cross(a: V, b: V) -> V {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn len(a: V) -> f32 { dot(a, a).sqrt() }

fn qmul(a: Q, b: Q) -> Q {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}
fn qnorm(q: Q) -> Q {
    let l = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
    [q[0] / l, q[1] / l, q[2] / l, q[3] / l]
}
fn rot(q: Q, v: V) -> V {
    let u = [q[0], q[1], q[2]];
    let t = mul(cross(u, v), 2.0);
    add(add(v, mul(t, q[3])), cross(u, t))
}

struct Rng(u32);
impl Rng {
    fn f(&mut self, lo: f32, hi: f32) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        lo + (hi - lo) * (self.0 >> 8) as f32 / (1u32 << 24) as f32
    }
}

#[derive(Clone, Copy)]
struct Body { p: V, v: V, w: V, q: Q }

const AXES: [V; 6] = [
    [1.0, 0.0, 0.0], [-1.0, 0.0, 0.0],
    [0.0, 1.0, 0.0], [0.0, -1.0, 0.0],
    [0.0, 0.0, 1.0], [0.0, 0.0, -1.0],
];

/// Eixo local que aponta para cima e o cosseno do desvio.
fn up_axis(q: Q) -> (usize, f32) {
    let mut best = (0, -2.0);
    for (i, a) in AXES.iter().enumerate() {
        let y = rot(q, *a)[1];
        if y > best.1 { best = (i, y) }
    }
    best
}

fn contact(b: &mut Body, r: V, n: V, bounce: f32, mu: f32) {
    let inv_i = 6.0 / (4.0 * H * H); // inércia do cubo de massa 1
    let vel = add(b.v, cross(b.w, r));
    let vn = dot(vel, n);
    if vn >= 0.0 { return }
    let e = if vn < -1.2 { bounce } else { 0.0 };
    let rn = cross(r, n);
    let jn = -(1.0 + e) * vn / (1.0 + inv_i * dot(rn, rn));
    b.v = add(b.v, mul(n, jn));
    b.w = add(b.w, mul(cross(r, n), jn * inv_i));

    let vel = add(b.v, cross(b.w, r));
    let vt = sub(vel, mul(n, dot(vel, n)));
    let s = len(vt);
    if s > 1e-5 {
        let t = mul(vt, -1.0 / s);
        let rt = cross(r, t);
        let jt = (s / (1.0 + inv_i * dot(rt, rt))).min(mu * jn);
        b.v = add(b.v, mul(t, jt));
        b.w = add(b.w, mul(rt, jt * inv_i));
    }
}

fn step(bodies: &mut [Body; 2]) {
    for b in bodies.iter_mut() {
        b.v[1] -= 34.0 * STEP;
        b.p = add(b.p, mul(b.v, STEP));
        let w = b.w;
        let dq = qmul([w[0], w[1], w[2], 0.0], b.q);
        for i in 0..4 { b.q[i] += 0.5 * STEP * dq[i] }
        b.q = qnorm(b.q);

        let mut sink: f32 = 0.0;
        for c in 0..8 {
            let s = |bit: usize| if c >> bit & 1 == 1 { H } else { -H };
            let r = rot(b.q, [s(0), s(1), s(2)]);
            let w = add(b.p, r);
            if w[1] < 0.0 {
                sink = sink.max(-w[1]);
                contact(b, r, [0.0, 1.0, 0.0], 0.38, 0.42);
            }
            for ax in [0usize, 2] {
                if w[ax].abs() > WALL {
                    let mut n = [0.0; 3];
                    n[ax] = -w[ax].signum();
                    contact(b, r, n, 0.45, 0.2);
                }
            }
        }
        b.p[1] += sink * 0.6;
        b.w = mul(b.w, 0.9985);
        b.v = mul(b.v, 0.9995);
    }

    // Entre os dados, contato esférico: barato e suficiente para que não se atravessem.
    let d = sub(bodies[1].p, bodies[0].p);
    let l = len(d).max(1e-4);
    let gap = 1.46 * 2.0 * H - l;
    if gap > 0.0 {
        let n = mul(d, 1.0 / l);
        bodies[0].p = sub(bodies[0].p, mul(n, gap * 0.25));
        bodies[1].p = add(bodies[1].p, mul(n, gap * 0.25));
        let vn = dot(sub(bodies[1].v, bodies[0].v), n);
        if vn < 0.0 {
            let j = mul(n, -0.7 * vn);
            bodies[0].v = sub(bodies[0].v, j);
            bodies[1].v = add(bodies[1].v, j);
        }
    }
}

fn attempt(seed: u32) -> Option<Vec<f32>> {
    let mut r = Rng(seed.wrapping_mul(0x9E37_79B9) ^ 0xA511_E9B3 | 1);
    for _ in 0..4 { r.f(0.0, 1.0); }
    let mut bodies = [0.0f32, 1.0].map(|i| Body {
        p: [-1.0 + i * 2.0 + r.f(-0.3, 0.3), r.f(3.2, 4.2) + i * 0.4, 3.3],
        v: [r.f(-1.8, 1.8), r.f(-1.0, 2.0), r.f(-11.0, -7.0)],
        w: [r.f(-18.0, -6.0), r.f(-9.0, 9.0), r.f(-12.0, 12.0)],
        q: qnorm([r.f(-1.0, 1.0), r.f(-1.0, 1.0), r.f(-1.0, 1.0), r.f(-1.0, 1.0)]),
    });
    let mut out = vec![0.0; HEADER];
    let mut still = 0;
    for frame in 0..MAX_FRAMES {
        for b in &bodies {
            out.extend_from_slice(&b.p);
            out.extend_from_slice(&b.q);
        }
        for _ in 0..SUB { step(&mut bodies) }
        let calm = bodies.iter().all(|b| {
            len(b.v) < 0.35 && len(b.w) < 0.5 && b.p[1] < H + 0.05 && up_axis(b.q).1 > 0.995
        });
        still = if calm { still + 1 } else { 0 };
        if still >= 6 {
            // Alinha exatamente com a mesa em poucos quadros.
            let from = bodies;
            let mut faces = [0usize; 2];
            let mut to = bodies;
            for i in 0..2 {
                let (face, _) = up_axis(from[i].q);
                faces[i] = face;
                let up = rot(from[i].q, AXES[face]);
                let ax = cross(up, [0.0, 1.0, 0.0]);
                to[i].q = qnorm(qmul([ax[0], ax[1], ax[2], 1.0 + up[1]], from[i].q));
                to[i].p[1] = H;
            }
            for k in 1..=SETTLE {
                let t = k as f32 / SETTLE as f32;
                for i in 0..2 {
                    let p = add(mul(from[i].p, 1.0 - t), mul(to[i].p, t));
                    let mut q = [0.0; 4];
                    for c in 0..4 { q[c] = from[i].q[c] * (1.0 - t) + to[i].q[c] * t }
                    out.extend_from_slice(&p);
                    out.extend_from_slice(&qnorm(q));
                }
            }
            out[0] = (frame + 1 + SETTLE) as f32;
            out[1] = faces[0] as f32;
            out[2] = faces[1] as f32;
            return Some(out);
        }
    }
    None
}

/// `[quadros, face0, face1, (x y z qx qy qz qw) x 2 por quadro]`, a 60 quadros por segundo.
/// Faces: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z, no referencial do dado.
pub fn simulate(seed: u32) -> Vec<f32> {
    for k in 0..64 {
        if let Some(t) = attempt(seed.wrapping_add(k * 7919)) { return t }
    }
    vec![0.0; HEADER]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dados_param_na_mesa_sem_se_sobrepor() {
        let mut faces = [0usize; 6];
        let mut frames = 0.0;
        let mut retries = 0;
        for seed in 0..500 {
            if attempt(seed).is_none() { retries += 1 }
            let t = simulate(seed);
            let n = t[0] as usize;
            assert!(n > 20, "semente {seed} não assentou");
            assert_eq!(t.len(), HEADER + n * STRIDE);
            assert!(t.iter().all(|v| v.is_finite()));
            let last = &t[t.len() - STRIDE..];
            for d in 0..2 {
                assert!((last[d * 7 + 1] - H).abs() < 1e-4);
                assert!(last[d * 7].abs() < WALL + 0.8 && last[d * 7 + 2].abs() < WALL + 0.8);
                faces[t[1 + d] as usize] += 1;
            }
            let gap = ((last[0] - last[7]).powi(2) + (last[2] - last[9]).powi(2)).sqrt();
            assert!(gap > 1.0, "dados sobrepostos: {gap}");
            frames += t[0];
        }
        println!("quadros médios {} tentativas extras {retries} faces {faces:?}", frames / 500.0);
        assert!(faces.iter().all(|&f| f > 80));
    }
}
