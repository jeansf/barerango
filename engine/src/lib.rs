//! Barerangô: regras, jogador automático e física dos dados, sem dependência do navegador.
//! A interface com o hospedeiro é um buffer de entrada e um de saída, em JSON.
//! Cada instância do módulo guarda uma partida.

pub mod board;
pub mod bot;
pub mod dice;
pub mod game;

use game::{Action, Config, Game, Saved};
use serde_json::{json, Value};
use std::cell::RefCell;

#[derive(Default)]
struct Host {
    input: Vec<u8>,
    output: Vec<u8>,
    frames: Vec<f32>,
    game: Option<Game>,
}

thread_local!(static HOST: RefCell<Host> = RefCell::new(Host::default()));

fn with<T>(f: impl FnOnce(&mut Host) -> T) -> T {
    HOST.with(|h| f(&mut h.borrow_mut()))
}

impl Host {
    fn reply(&mut self, r: Result<Value, String>) -> i32 {
        let (code, v) = match r {
            Ok(v) => (0, v),
            Err(e) => (1, Value::String(e)),
        };
        self.output = serde_json::to_vec(&v).unwrap();
        code
    }

    fn outcome(&self, events: Vec<Value>) -> Value {
        json!({ "events": events, "state": self.game.as_ref().unwrap().view() })
    }
}

/// Reserva o buffer de entrada e devolve o endereço onde escrever.
#[no_mangle]
pub extern "C" fn input(len: usize) -> *mut u8 {
    with(|h| {
        h.input = vec![0; len];
        h.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn output_ptr() -> *const u8 {
    with(|h| h.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn output_len() -> usize {
    with(|h| h.output.len())
}

/// Entrada: `Config`. Saída: `{events, state}`. Devolve 0 se deu certo; 1 deixa o motivo na saída.
#[no_mangle]
pub extern "C" fn start() -> i32 {
    with(|h| {
        let r = serde_json::from_slice::<Config>(&h.input)
            .map_err(|e| e.to_string())
            .and_then(|c| Game::new(c).map_err(String::from));
        let r = r.map(|g| {
            h.game = Some(g);
            h.outcome(vec![])
        });
        h.reply(r)
    })
}

/// Entrada: um `state` de antes, com `seed` nova. Saída como em `start`.
#[no_mangle]
pub extern "C" fn resume() -> i32 {
    with(|h| {
        let r = serde_json::from_slice::<Saved>(&h.input)
            .map_err(|e| e.to_string())
            .and_then(|s| Game::resume(s).map_err(String::from));
        let r = r.map(|g| {
            h.game = Some(g);
            h.outcome(vec![])
        });
        h.reply(r)
    })
}

/// Entrada: `Action` em JSON.
#[no_mangle]
pub extern "C" fn act(player: usize) -> i32 {
    with(|h| {
        let r = match (&mut h.game, serde_json::from_slice::<Action>(&h.input)) {
            (None, _) => Err("Partida não iniciada.".into()),
            (_, Err(_)) => Err("Ação inválida.".into()),
            (Some(g), Ok(a)) => g.act(player, a).map_err(String::from),
        };
        let r = r.map(|ev| h.outcome(ev));
        h.reply(r)
    })
}

/// Joga por quem precisa agir. `careful` = 1 faz só o mínimo.
#[no_mangle]
pub extern "C" fn auto(careful: i32) -> i32 {
    with(|h| {
        let r = match &mut h.game {
            None => Err("Partida não iniciada.".into()),
            Some(g) => {
                let (p, a) = bot::choose(g, careful != 0);
                g.act(p, a).map_err(String::from)
            }
        };
        let r = r.map(|ev| h.outcome(ev));
        h.reply(r)
    })
}

#[no_mangle]
pub extern "C" fn tiles() -> i32 {
    with(|h| h.reply(Ok(json!(board::BOARD.to_vec()))))
}

/// Simula o lance e devolve o endereço da trajetória; `dice_len` dá o tamanho em `f32`.
#[no_mangle]
pub extern "C" fn dice(seed: u32) -> *const f32 {
    with(|h| {
        h.frames = dice::simulate(seed);
        h.frames.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn dice_len() -> usize {
    with(|h| h.frames.len())
}

#[cfg(test)]
mod tests;
