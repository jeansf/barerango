//! Jogador automático: ocupa lugares vagos e joga por quem caiu ou estourou o tempo.

use crate::board::*;
use crate::game::*;

/// Valor subjetivo de um conjunto de propriedades: grupos avançados e completos valem mais.
fn worth(g: &Game, p: usize, owner: &dyn Fn(usize) -> Option<usize>) -> i32 {
    (0..SIZE)
        .filter(|&t| owner(t) == Some(p))
        .map(|t| {
            let all = siblings(t).count() as i32;
            let have = siblings(t).filter(|&i| owner(i) == Some(p)).count() as i32;
            let base = g.value(t);
            let bonus = if BOARD[t].kind == Kind::Mall {
                15 * (have - 1)
            } else if have == all {
                110
            } else {
                40 * (have - 1) / (all - 1)
            };
            base * (100 + bonus) / 100
        })
        .sum()
}

/// Ganho de cada lado, sem contar o dinheiro: (quem propõe, quem responde).
fn gains(g: &Game, t: &Trade) -> (i32, i32) {
    let now = |i: usize| g.deeds[i].owner;
    let after = |i: usize| {
        if t.give.contains(&i) {
            Some(t.to)
        } else if t.take.contains(&i) {
            Some(t.from)
        } else {
            g.deeds[i].owner
        }
    };
    (
        worth(g, t.from, &after) - worth(g, t.from, &now),
        worth(g, t.to, &after) - worth(g, t.to, &now),
    )
}

/// O que quem responde exige em dinheiro para fechar negócio (pode ser negativo).
fn asking(g: &Game, t: &Trade) -> i32 {
    let (from, to) = gains(g, t);
    // Não entrega a peça que falta para o outro ganhar.
    if g.goals(t.from).iter().any(|(_, m)| !m.is_empty() && m.iter().all(|i| t.take.contains(i))) {
        return i32::MAX / 4;
    }
    -to + from.max(0) * 35 / 100 + 10
}

fn reserve(g: &Game, p: usize) -> i32 {
    // Guarda o bastante para o aluguel mais caro que pode aparecer logo adiante.
    let pos = g.players[p].pos;
    let risk = (2..=12)
        .map(|n| (pos + n) % SIZE)
        .filter(|&t| g.deeds[t].owner.is_some_and(|o| o != p))
        .map(|t| g.rent(t))
        .max()
        .unwrap_or(0);
    60 + risk.min(500) * 7 / 10
}

/// Caiu no imóvel que falta para fechar o grupo: tenta com dinheiro e, se preciso, com uma troca.
fn propose(g: &mut Game, p: usize) -> Option<Action> {
    let t = g.deal()?;
    if g.round < g.bot_wait[p] || BOARD[t].kind != Kind::Lot || siblings(t).any(|i| i != t && g.deeds[i].owner != Some(p)) {
        return None;
    }
    let o = g.deeds[t].owner?;
    let money = g.players[p].money;
    let mut options: Vec<Vec<usize>> = vec![vec![]];
    options.extend(
        g.held(p)
            .filter(|&i| siblings(i).filter(|&s| g.deeds[s].owner == Some(p)).count() == 1)
            .map(|i| vec![i]),
    );
    for give in options {
        let mut trade = Trade { from: p, to: o, give, take: vec![t], cash: 0 };
        let cash = (asking(g, &trade) + 14) / 10 * 10;
        trade.cash = cash;
        let (gain, _) = gains(g, &trade);
        if cash <= money - reserve(g, p) && cash < gain && -cash <= g.players[o].money {
            g.bot_wait[p] = g.round + 1;
            return Some(Action::Offer { to: o, give: trade.give, take: trade.take, cash });
        }
    }
    None
}

/// Vende o que rende menos em relação ao que vale, de preferência o que basta para pagar.
fn raise_cash(g: &Game, p: usize, amount: i32) -> Action {
    let need = amount - g.players[p].money;
    let best = g.held(p).min_by_key(|&t| (g.value(t) / 2 < need, g.rent(t) * 100 / g.value(t).max(1), g.value(t)));
    match best {
        Some(tile) => Action::Sell { tiles: vec![tile] },
        None => Action::Resign,
    }
}

/// Alguém ganha se ficar com esta casa.
fn decisive(g: &Game, t: usize) -> bool {
    (0..g.players.len()).any(|p| !g.players[p].out && g.goals(p).iter().any(|(_, m)| m.as_slice() == [t]))
}

fn houses(spare: i32, cost: i32, max: u8) -> u8 {
    (spare.max(0) / cost.max(1)).min(max as i32) as u8
}

/// `careful`: jogada mínima, para quem estourou o tempo. Não compra, não constrói e não negocia por ele.
pub fn choose(g: &mut Game, careful: bool) -> (usize, Action) {
    let p = g.actor();
    if let Some(t) = &g.trade {
        let ok = !careful && t.cash >= asking(g, t);
        return (p, if ok { Action::Accept } else { Action::Reject });
    }
    if !careful {
        if let Some(offer) = propose(g, p) {
            return (p, offer);
        }
    }
    let money = g.players[p].money;
    let spare = money - reserve(g, p);
    let act = match g.phase {
        Phase::Debt { amount, .. } => {
            if money >= amount { Action::Pay } else { raise_cash(g, p, amount) }
        }
        Phase::Buy { .. } | Phase::Build { .. } | Phase::Takeover { .. } | Phase::Host | Phase::Pick { .. } | Phase::Blame | Phase::Bet if careful => Action::Skip,
        Phase::Buy { tile } => {
            let b = &BOARD[tile];
            let near = siblings(tile).any(|i| i != tile && g.deeds[i].owner.is_some());
            let keep = if near || decisive(g, tile) { 0 } else { reserve(g, p) / 2 };
            if money - b.price >= keep {
                Action::Buy { houses: houses(spare - b.price, b.build, g.cap(p, tile)) }
            } else {
                Action::Skip
            }
        }
        Phase::Build { tile } => match houses(spare, BOARD[tile].build, g.cap(p, tile) - g.deeds[tile].level) {
            0 => Action::Skip,
            n => Action::Build { houses: n },
        },
        Phase::Takeover { tile, cost } => {
            // Perder a disputa não custa nada: vale tentar o que ajuda a fechar um grupo.
            let near = siblings(tile).any(|i| i != tile && g.deeds[i].owner == Some(p));
            if decisive(g, tile) || near && spare >= cost { Action::Buy { houses: 0 } } else { Action::Skip }
        }
        Phase::Host => match g.held(p).filter(|&t| g.can_host(p, t)).max_by_key(|&t| g.rent(t) / g.boost(t)) {
            Some(tile) if spare >= HOSTING => Action::Host { tile },
            _ => Action::Skip,
        },
        Phase::Pick { card } => {
            // Contra os outros, o que mais dói, e antes de tudo quem está para vencer; a favor, o que mais rende.
            let close = |t: usize| {
                let o = g.deeds[t].owner.unwrap();
                o != p && g.goals(o).iter().any(|(_, m)| m.len() == 1) && g.goals(o).iter().any(|(_, m)| m.len() <= 1 && !m.contains(&t))
            };
            let score = |t: usize| match card {
                Pick::Quake => g.value(t) + g.rent(t) + if close(t) { 1500 } else { 0 },
                Pick::House => BOARD[t].rent[g.deeds[t].level as usize + 1] * g.boost(t),
                _ => g.rent(t),
            };
            match (0..SIZE).filter(|&t| g.can_pick(p, card, t)).max_by_key(|&t| score(t)) {
                Some(tile) => Action::Pick { tile },
                None => Action::Skip,
            }
        }
        // Tira de circulação quem está mais rico: é quem compra mais.
        Phase::Blame => match (0..g.players.len()).filter(|&o| g.can_blame(p, o)).max_by_key(|&o| g.net(o)) {
            Some(to) => Action::Blame { to },
            None => Action::Skip,
        },
        Phase::Bet if spare >= STAKE => Action::Bet { even: g.round % 2 == 0 },
        Phase::Bet => Action::Skip,
        Phase::Roll if !careful => {
            let pl = &g.players[p];
            if pl.jail > 0 {
                let free = (0..SIZE).filter(|&t| ownable(t) && g.deeds[t].owner.is_none()).count();
                if pl.passes > 0 {
                    return (p, Action::UsePass);
                }
                if free > 6 && spare > BAIL * 3 {
                    return (p, Action::Bail);
                }
            }
            if pl.ticket && money >= FARE {
                let budget = money - FARE;
                let score = |t: usize| {
                    let b = &BOARD[t];
                    let mine = g.deeds[t].owner == Some(p);
                    let room = g.cap(p, t).saturating_sub(g.deeds[t].level);
                    if mine {
                        return if room > 0 && spare - FARE >= b.build { b.price * 2 } else { 0 };
                    }
                    if budget < b.price {
                        return 0;
                    }
                    if decisive(g, t) { 10_000 } else { b.price * (1 + siblings(t).filter(|&i| g.deeds[i].owner == Some(p)).count() as i32) }
                };
                if let Some(tile) = (0..SIZE).filter(|&t| g.can_ride(p, t) && score(t) > 0).max_by_key(|&t| score(t)) {
                    return (p, Action::Ride { tile });
                }
            }
            Action::Roll
        }
        Phase::Roll | Phase::Duel { .. } => Action::Roll,
        Phase::End | Phase::Over { .. } => Action::End,
    };
    (p, act)
}
