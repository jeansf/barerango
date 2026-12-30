use crate::board::*;
use crate::bot;
use crate::game::*;

fn game(n: usize, seed: u64) -> Game {
    let mut g = Game::new(Config {
        players: (0..n).map(|i| format!("J{i}")).collect(),
        cash: 2000,
        max_rounds: 0,
        trading: true,
        cup_leaves: false,
        seed: seed.to_string(),
    })
    .unwrap();
    g.turn = 0;
    g.players.iter_mut().for_each(|p| p.money = 2000);
    for d in &mut g.deeds {
        d.party = false;
    }
    g
}

fn own(g: &mut Game, p: usize, tiles: &[usize]) {
    for &t in tiles {
        g.deeds[t].owner = Some(p);
    }
}

/// Procura uma semente em que o primeiro lance leva até a casa `t`, sem dupla, e lança.
fn land(setup: impl Fn(&mut Game), t: usize) -> Game {
    for seed in 0..5000 {
        let mut g = game(3, seed);
        g.players[0].pos = (t + SIZE - 5) % SIZE;
        g.players[0].laps = 1;
        setup(&mut g);
        g.act(0, Action::Roll).unwrap();
        if g.dice[0] != g.dice[1] && g.dice[0] + g.dice[1] == 5 {
            return g;
        }
    }
    panic!("nenhuma semente serve");
}

const BUY: Action = Action::Buy { houses: 0 };

#[test]
fn tabuleiro_de_brasilia() {
    assert_eq!(SIZE, 4 * 8);
    for (i, k) in [(0, Kind::Start), (8, Kind::Jail), (16, Kind::Cup), (24, Kind::Station)] {
        assert_eq!(BOARD[i].kind, k);
    }
    let count = |k| BOARD.iter().filter(|b| b.kind == k).count();
    assert_eq!((count(Kind::Luck), count(Kind::Mall), count(Kind::Lot), count(Kind::Tax)), (3, 4, 20, 1));
    let prices: Vec<i32> = BOARD.iter().filter(|b| b.kind == Kind::Lot).map(|b| b.price).collect();
    assert!(prices.windows(2).all(|w| w[0] < w[1]), "do bairro mais barato ao mais caro");
    for t in (0..SIZE).filter(|&t| BOARD[t].kind == Kind::Lot) {
        assert!((2..=3).contains(&siblings(t).count()));
        assert!(BOARD[t].rent.windows(2).all(|w| w[0] < w[1]));
    }
}

#[test]
fn compra_com_casas_ou_recusa() {
    let g = land(|_| {}, 13);
    assert_eq!(g.phase, Phase::Buy { tile: 13 });
    let mut h = g.clone();
    h.act(0, Action::Skip).unwrap();
    assert_eq!((h.deeds[13].owner, h.players[0].money, h.phase), (None, 2000, Phase::End));
    let mut h = g.clone();
    assert!(h.act(0, Action::Buy { houses: 4 }).is_err(), "hotel não sai na compra");
    h.act(0, Action::Buy { houses: 3 }).unwrap();
    assert_eq!((h.deeds[13].owner, h.deeds[13].level, h.players[0].money), (Some(0), 3, 2000 - 180 - 3 * BOARD[13].build));
    // Sem dinheiro para o terreno não há o que decidir.
    assert_eq!(land(|g| g.players[0].money = 179, 13).phase, Phase::End);
    // Na primeira volta, no máximo duas casas.
    let mut h = land(|g| g.players[0].laps = 0, 13);
    assert!(h.act(0, Action::Buy { houses: 3 }).is_err());
    h.act(0, Action::Buy { houses: 2 }).unwrap();
}

#[test]
fn hotel_so_ao_voltar_ao_terreno_com_tres_casas() {
    let at = |level| land(move |g| { own(g, 0, &[13]); g.deeds[13].level = level }, 13);
    let mut g = at(1);
    assert!(g.act(0, Action::Build { houses: 3 }).is_err() && g.act(0, Action::Build { houses: 0 }).is_err());
    g.act(0, Action::Build { houses: 2 }).unwrap();
    assert_eq!((g.deeds[13].level, g.phase), (3, Phase::End));
    let mut g = at(3);
    g.act(0, Action::Build { houses: 1 }).unwrap();
    assert_eq!(g.deeds[13].level, HOTEL);
    assert_eq!(at(HOTEL).phase, Phase::End);
}

#[test]
fn aluguel_soma_grupo_festa_e_copa() {
    let mut g = game(2, 1);
    own(&mut g, 0, &[5]);
    let base = BOARD[5].rent[0];
    assert_eq!(g.rent(5), base);
    g.deeds[5].party = true;
    assert_eq!(g.rent(5), base * 2);
    g.deeds[5].cups = 1;
    assert_eq!(g.rent(5), base * 3);
    own(&mut g, 0, &[7]);
    assert_eq!(g.rent(5), base * 3, "faltam dois do grupo");
    own(&mut g, 0, &[6]);
    assert_eq!(g.rent(5), base * 6);
    g.deeds[5].cups = 200;
    assert_eq!(g.boost(5), 7, "teto: Copa de 6 vezes mais a festa");
    own(&mut g, 1, &[4, 12, 20]);
    assert_eq!(g.rent(4), BOARD[4].rent[2]);
}

/// Leva a disputa até o fim e devolve as somas de cada rodada.
fn duel(g: &mut Game) -> Vec<[u64; 2]> {
    let mut sums = vec![];
    while matches!(g.phase, Phase::Duel { .. }) {
        let p = g.actor();
        assert!(g.act(1 - p, Action::Roll).is_err(), "um lance de cada vez");
        for e in g.act(p, Action::Roll).unwrap() {
            if e["e"] == "clash" {
                sums.push([0, 1].map(|i| e["sums"][i].as_u64().unwrap()));
            }
        }
    }
    sums
}

#[test]
fn imovel_de_outro_se_disputa_em_melhor_de_tres() {
    let setup = |g: &mut Game| {
        own(g, 1, &[13]);
        g.deeds[13].level = 1;
    };
    let (rent, cost) = (BOARD[13].rent[1], (180 + BOARD[13].build) * 2);
    let (mut won, mut kept, mut tied) = (0, 0, 0);
    let start = land(setup, 13);
    assert_eq!(start.players[1].money, 2000 + rent);
    assert_eq!(start.phase, Phase::Takeover { tile: 13, cost });
    for luck in 0..200 {
        let mut v = start.view();
        v["seed"] = luck.to_string().into();
        let mut g = Game::resume(serde_json::from_value(v).unwrap()).unwrap();
        g.act(0, BUY).unwrap();
        assert_eq!((g.phase, g.actor()), (Phase::Duel { tile: 13, cost, wins: [0, 0], thrown: None }, 0));
        let sums = duel(&mut g);
        let wins = [0, 1].map(|i| sums.iter().filter(|s| s[i] > s[1 - i]).count());
        tied += sums.len() - wins[0] - wins[1];
        assert_eq!(wins[0].max(wins[1]), 2);
        assert_eq!((g.phase, g.deeds[13].level), (Phase::End, 1));
        if wins[0] == 2 {
            won += 1;
            assert_eq!((g.deeds[13].owner, g.players[0].money, g.players[1].money), (Some(0), 2000 - rent - cost, 2000 + rent + cost));
        } else {
            kept += 1;
            assert_eq!((g.deeds[13].owner, g.players[0].money, g.players[1].money), (Some(1), 2000 - rent, 2000 + rent));
        }
    }
    assert!(won > 70 && kept > 70 && tied > 10, "ganhou {won}, perdeu {kept}, empates {tied}");
    // Sem dinheiro para pagar não há disputa; hotel e shopping estão protegidos.
    assert_eq!(land(|g| { setup(g); g.players[0].money = rent + cost - 1 }, 13).phase, Phase::End);
    assert_eq!(land(|g| { setup(g); g.deeds[13].level = HOTEL }, 13).phase, Phase::End);
    assert_eq!(land(|g| own(g, 1, &[12]), 12).phase, Phase::End);
}

#[test]
fn desistir_encerra_a_disputa() {
    let mut g = land(|g| own(g, 1, &[13]), 13);
    let mut early = g.clone();
    early.act(1, Action::Resign).unwrap();
    assert_eq!((early.phase, early.deeds[13].owner), (Phase::End, None));
    assert!(early.act(0, BUY).is_err());
    g.act(0, BUY).unwrap();
    g.act(0, Action::Roll).unwrap();
    assert_eq!(g.actor(), 1);
    let mut quit = g.clone();
    quit.act(0, Action::Resign).unwrap();
    assert_eq!((quit.phase, quit.turn, quit.deeds[13].owner), (Phase::Roll, 1, Some(1)));
    g.act(1, Action::Resign).unwrap();
    assert_eq!((g.phase, g.deeds[13].owner), (Phase::End, None));
}

#[test]
fn copa_valoriza_um_imovel_proprio() {
    assert_eq!(land(|_| {}, 16).phase, Phase::End, "sem imóvel não há o que sediar");
    let mut g = land(|g| own(g, 0, &[13]), 16);
    assert_eq!(g.phase, Phase::Host);
    assert!(g.act(0, Action::Host { tile: 14 }).is_err() && g.act(0, Action::Host { tile: 999 }).is_err());
    g.act(0, Action::Host { tile: 13 }).unwrap();
    assert_eq!((g.boost(13), g.players[0].money, g.phase), (2, 2000 - HOSTING, Phase::End));
}

/// Opção da sala: vendida a sede, a Copa sai do terreno e a próxima continua a contagem.
#[test]
fn copa_sai_do_terreno_vendido_se_a_sala_pedir() {
    let start = |leaves: bool| {
        let mut g = game(3, 1);
        g.cup_leaves = leaves;
        own(&mut g, 0, &[13, 14]);
        g.turn = 0;
        g.deeds[13].party = false;
        g.deeds[13].cups = 2;
        g
    };
    let sell = |mut g: Game| {
        g.players[0].money = 0;
        g.phase = Phase::Debt { amount: 1, to: None };
        let ev = g.act(0, Action::Sell { tiles: vec![13] }).unwrap();
        (ev.iter().any(|e| e["e"] == "cupLeft"), g)
    };
    let (left, g) = sell(start(false));
    assert_eq!((left, g.deeds[13].cups), (false, 2), "sem a opção, ela fica no terreno");

    let (left, mut g) = sell(start(true));
    assert_eq!((left, g.boost(13)), (true, 1));
    assert_eq!(g.view()["cup"], 4, "a 3ª Copa ainda vale 4 vezes");
    // Quem retoma a partida em outra máquina mantém a opção e a contagem.
    let mut saved = g.view();
    saved["seed"] = "7".into();
    let again = Game::resume(serde_json::from_value(saved).unwrap()).unwrap();
    assert_eq!((again.cup_leaves, again.last_cup), (true, 2));
    (g.turn, g.phase, g.players[0].money) = (0, Phase::Host, 2000);
    g.deeds[14].party = false;
    g.act(0, Action::Host { tile: 14 }).unwrap();
    assert_eq!(g.boost(14), 4);

    let mut g = start(true);
    g.act(0, Action::Resign).unwrap();
    assert_eq!((g.deeds[13].cups, g.last_cup), (0, 2), "falir ou sair também vende tudo");

    let mut g = start(true);
    g.trade = Some(Trade { from: 1, to: 0, give: vec![], take: vec![13], cash: 100 });
    g.act(0, Action::Accept).unwrap();
    assert_eq!((g.deeds[13].owner, g.deeds[13].cups, g.last_cup), (Some(1), 0, 2), "negociar com outro jogador também é vender");
}

#[test]
fn copa_tem_uma_sede_por_vez_e_vale_mais_a_cada_edicao() {
    let mut g = land(|g| { own(g, 0, &[13, 14]); own(g, 1, &[5]); }, 16);
    let host = |g: &mut Game, tile: usize| {
        let p = g.deeds[tile].owner.unwrap();
        (g.turn, g.phase, g.players[p].money) = (p, Phase::Host, 2000);
        g.act(p, Action::Host { tile }).unwrap();
        g.boost(tile)
    };
    assert_eq!(host(&mut g, 13), 2);
    assert_eq!(host(&mut g, 5), 3, "a 2ª Copa vale 3 vezes");
    assert_eq!((g.boost(13), g.rent(5)), (1, BOARD[5].rent[0] * 3), "a sede antiga deixa de valer");
    assert_eq!(host(&mut g, 5), 4, "a mesma sede pode receber a seguinte");
    // Vender a sede ao banco não zera a contagem.
    (g.deeds[5].owner, g.deeds[5].level) = (None, 0);
    assert_eq!(host(&mut g, 14), 5);
    for _ in 0..9 {
        host(&mut g, 14);
    }
    assert_eq!(g.boost(14), 6);
    assert_eq!(g.deeds.iter().filter(|d| d.cups > 0).count(), 1);
}

#[test]
fn fechar_um_grupo_anuncia_o_monopolio() {
    let last = |owned: &'static [usize]| {
        let mut g = land(|g| own(g, 0, owned), 13);
        g.act(0, BUY).unwrap().into_iter().filter(|e| e["e"] == "monopoly").collect::<Vec<_>>()
    };
    assert!(last(&[14]).is_empty(), "falta um do grupo");
    let e = last(&[14, 15]);
    assert_eq!((e.len(), &e[0]["p"], &e[0]["tiles"]), (1, &serde_json::json!(0), &serde_json::json!([13, 14, 15])));
}

#[test]
fn rodoviaria_leva_na_jogada_seguinte() {
    let mut g = land(|g| { own(g, 1, &[31]); own(g, 0, &[13]) }, 24);
    assert!(g.players[0].ticket && g.phase == Phase::End);
    g.act(0, Action::End).unwrap();
    g.turn = 0;
    g.phase = Phase::Roll;
    for t in [31, 0, 30, 16, 999] {
        assert!(g.act(0, Action::Ride { tile: t }).is_err());
    }
    let mut own_lot = g.clone();
    own_lot.act(0, Action::Ride { tile: 13 }).unwrap();
    assert_eq!((own_lot.phase, own_lot.players[0].money), (Phase::Build { tile: 13 }, 2000 - FARE + SALARY));
    g.act(0, Action::Ride { tile: 29 }).unwrap();
    assert_eq!((g.phase, g.players[0].money, g.players[0].ticket), (Phase::Buy { tile: 29 }, 2000 - FARE, false));
}

/// A escolha é só na próxima vez, mesmo para quem chega com dupla.
#[test]
fn rodoviaria_encerra_a_jogada_ate_com_dupla() {
    let g = (0..5000)
        .find_map(|seed| {
            let mut g = game(3, seed);
            g.players[0].pos = 24 - 6;
            g.act(0, Action::Roll).unwrap();
            (g.dice == [3, 3]).then_some(g)
        })
        .unwrap();
    assert_eq!((g.players[0].pos, g.players[0].ticket, g.phase), (24, true, Phase::End));
}

#[test]
fn nahora_prende_quem_cai_e_iptu_leva_dez_por_cento() {
    let mut g = land(|_| {}, 8);
    assert_eq!((g.players[0].jail, g.phase), (1, Phase::End));
    g.turn = 0;
    g.phase = Phase::Roll;
    g.act(0, Action::Bail).unwrap();
    assert_eq!((g.players[0].jail, g.players[0].money), (0, 2000 - BAIL));
    let g = land(|g| own(g, 0, &[31]), 30);
    assert_eq!(g.players[0].money, 2000 - 260);
}

#[test]
fn divida_se_paga_vendendo_imoveis() {
    let setup = |g: &mut Game| {
        own(g, 1, &[13]);
        g.deeds[13].level = HOTEL;
        g.players[0].money = 200;
        own(g, 0, &[31, 9]);
        g.deeds[31].level = 1;
    };
    let v = BOARD[13].rent[4];
    let mut g = land(setup, 13);
    assert_eq!(g.phase, Phase::Debt { amount: v, to: Some(1) });
    assert!(g.act(0, Action::Pay).is_err() && g.act(0, Action::Sell { tiles: vec![13] }).is_err());
    assert!(g.act(0, Action::Sell { tiles: vec![] }).is_err() && g.act(0, Action::Sell { tiles: vec![31, 31] }).is_err());
    let mut both = g.clone();
    // Vendeu o bastante: a dívida é quitada na mesma hora.
    g.act(0, Action::Sell { tiles: vec![31] }).unwrap();
    assert_eq!((g.players[0].money, g.players[1].money), (200 + (600 + BOARD[31].build) / 2 - v, 2000 + v));
    assert_eq!((g.deeds[31].owner, g.deeds[31].level), (None, 0));
    // Vários de uma vez.
    both.act(0, Action::Sell { tiles: vec![9, 31] }).unwrap();
    assert_eq!((both.players[0].money, both.deeds[9].owner), (200 + (600 + BOARD[31].build) / 2 + 70 - v, None));
    assert!(!matches!(both.phase, Phase::Debt { .. }));
}

#[test]
fn falencia_vende_tudo_e_o_credor_fica_com_o_que_der() {
    let setup = |g: &mut Game| {
        own(g, 1, &[13]);
        g.deeds[13].level = HOTEL;
        g.players[0].money = 40;
        own(g, 0, &[9, 10]);
        g.deeds[9].level = 1;
    };
    let g = land(setup, 13);
    // Terrenos de 140 (com uma casa de 80) e 160, pela metade: 110 + 80, mais os 40 em dinheiro.
    assert!(BOARD[13].rent[4] > 230);
    assert_eq!((g.players[0].money, g.players[1].money), (0, 2000 + 230));
    assert!(g.players[0].out && g.turn == 1);
    for t in [9, 10] {
        assert_eq!((g.deeds[t].owner, g.deeds[t].level), (None, 0));
    }
    // Quem desiste devendo paga antes de sair, e só o que deve.
    let mut g = land(|g| { setup(g); own(g, 0, &[31]) }, 13);
    assert!(matches!(g.phase, Phase::Debt { .. }));
    g.act(0, Action::Resign).unwrap();
    assert_eq!((g.players[1].money, g.deeds[31].owner), (2000 + BOARD[13].rent[4], None));
}

#[test]
fn divida_com_quem_desistiu_vai_para_o_banco() {
    let mut g = game(3, 1);
    g.phase = Phase::Debt { amount: 300, to: Some(1) };
    g.act(1, Action::Resign).unwrap();
    assert_eq!((g.phase, g.turn), (Phase::Debt { amount: 300, to: None }, 0));
    g.act(0, Action::Pay).unwrap();
    assert_eq!((g.players[0].money, g.players[1].money), (1700, 0));
}

#[test]
fn vence_por_shoppings_lado_ou_tres_grupos() {
    for (have, last) in [
        (vec![4, 12, 20], 28),
        (vec![9, 10, 13, 14], 15),
        (vec![1, 3, 5, 6, 7, 25], 26),
    ] {
        let mut g = land(|g| own(g, 0, &have), last);
        assert!(g.view()["close"][0].as_array().unwrap().iter().any(|c| c[1] == last));
        g.act(0, BUY).unwrap();
        assert_eq!(g.phase, Phase::Over { winner: 0 });
    }
}

#[test]
fn negocio_so_do_imovel_em_que_caiu_e_com_aceite() {
    let setup = |g: &mut Game| {
        own(g, 0, &[5]);
        own(g, 1, &[7, 13]);
        own(g, 2, &[14]);
    };
    let offer = |to, take: usize, cash| Action::Offer { to, give: vec![5], take: vec![take], cash };
    let mut g = land(setup, 13);
    assert_eq!(g.view()["can"]["trade"], serde_json::json!([13]));
    assert!(g.act(1, offer(0, 5, 0)).is_err());
    for bad in [offer(1, 7, 0), offer(2, 14, 0), offer(2, 13, 0), offer(1, 13, 2001), offer(1, 13, i32::MIN)] {
        assert!(g.act(0, bad).is_err());
    }
    for give in [vec![5, 5], vec![99], vec![7]] {
        assert!(g.act(0, Action::Offer { to: 1, give, take: vec![13], cash: 0 }).is_err());
    }
    assert!(g.act(0, Action::Offer { to: 1, give: vec![5], take: vec![], cash: 0 }).is_err());
    let before = (g.players[0].money, g.players[1].money);
    g.act(0, offer(1, 13, 100)).unwrap();
    assert_eq!(g.actor(), 1);
    assert!(g.act(0, Action::Roll).is_err() && g.act(2, Action::Accept).is_err());
    let mut no = g.clone();
    no.act(1, Action::Reject).unwrap();
    assert!(matches!(no.phase, Phase::Takeover { .. }), "recusado, ainda dá para tomar");
    g.act(1, Action::Accept).unwrap();
    assert_eq!((g.deeds[5].owner, g.deeds[13].owner, g.phase), (Some(1), Some(0), Phase::End));
    assert_eq!((g.players[0].money, g.players[1].money), (before.0 - 100, before.1 + 100));

    // Shopping não se toma, mas se negocia; no turno seguinte, parado ali, já não.
    let mut g = land(|g| own(g, 1, &[12]), 12);
    assert_eq!((g.phase, g.deal()), (Phase::End, Some(12)));
    g.act(0, Action::End).unwrap();
    g.turn = 0;
    assert_eq!((g.phase, g.deal()), (Phase::Roll, None));

    // Desligado na sala, que é o padrão.
    let mut g = land(|g| { setup(g); g.trading = false }, 13);
    assert_eq!(g.deal(), None);
    assert!(g.act(0, offer(1, 13, 100)).is_err());
}

#[test]
fn cartas_metade_sorte_metade_azar() {
    assert_eq!(CARDS.len(), GOOD * 2);
    let (good, bad) = CARDS.split_at(GOOD);
    let harmful = |e: &Effect| {
        use Effect::*;
        matches!(e, Cash(..0) | Back(_) | Jail | Repairs(..) | Share(101..) | ToEach(_) | Robin(_) | Quake | Fire | Dark | Expropriate)
    };
    assert!(!good.iter().any(|(_, e)| harmful(e)));
    assert!(bad.iter().all(|(_, e)| harmful(e)));
}

/// Cai em Sorte ou Azar e tira a carta com este efeito.
fn card(setup: impl Fn(&mut Game), want: impl Fn(&Effect) -> bool) -> Game {
    let k = CARDS.iter().position(|(_, e)| want(e)).unwrap();
    land(|g| { setup(g); g.deck = vec![k as u8]; }, 11)
}

#[test]
fn terremoto_derruba_tudo_menos_hotel() {
    let setup = |g: &mut Game| {
        own(g, 1, &[13, 14, 12]);
        own(g, 0, &[1]);
        g.deeds[13].level = 3;
        g.deeds[14].level = HOTEL;
    };
    let mut g = card(setup, |e| matches!(e, Effect::Choose(Pick::Quake)));
    assert!(matches!(g.phase, Phase::Pick { card: Pick::Quake }));
    assert_eq!(g.view()["can"]["pick"], serde_json::json!([13]), "hotel, shopping e o que é meu ficam de fora");
    for t in [14, 12, 1, 2, SIZE] {
        assert!(g.act(0, Action::Pick { tile: t }).is_err());
    }
    let ev = g.act(0, Action::Pick { tile: 13 }).unwrap();
    assert_eq!(ev[0]["e"], "quake");
    assert_eq!((g.deeds[13].owner, g.deeds[13].level), (None, 0));
    assert_eq!(g.phase, Phase::End);
    // O de azar sorteia entre todos.
    let g = card(setup, |e| matches!(e, Effect::Quake));
    assert_eq!(g.deeds[14].owner, Some(1));
    assert_eq!([1, 13].iter().filter(|&&t| g.deeds[t].owner.is_none()).count(), 1);
}

#[test]
fn incendio_apagao_mutirao_e_festa() {
    let setup = |g: &mut Game| {
        own(g, 1, &[13, 14]);
        own(g, 0, &[1, 3]);
        g.deeds[13].level = HOTEL;
        g.deeds[1].level = 2;
        g.deeds[3].level = 3;
    };
    let mut g = card(setup, |e| matches!(e, Effect::Choose(Pick::Fire)));
    g.act(0, Action::Pick { tile: 13 }).unwrap();
    assert_eq!((g.deeds[13].owner, g.deeds[13].level), (Some(1), 3), "o hotel vira três casas");
    let g = card(setup, |e| matches!(e, Effect::Fire));
    assert_eq!((g.deeds[1].level, g.deeds[3].level), (2, 2), "queima a mais valiosa");

    let mut g = card(setup, |e| matches!(e, Effect::Choose(Pick::Dark)));
    let before = g.rent(13);
    g.act(0, Action::Pick { tile: 13 }).unwrap();
    assert!(before > 0 && g.rent(13) == 0);
    g.round += DARK;
    assert_eq!(g.rent(13), before, "a luz volta");

    let mut g = card(setup, |e| matches!(e, Effect::Choose(Pick::House)));
    let money = g.players[0].money;
    assert!(g.act(0, Action::Pick { tile: 3 }).is_err(), "hotel não vem de graça");
    g.act(0, Action::Pick { tile: 1 }).unwrap();
    assert_eq!((g.deeds[1].level, g.players[0].money), (3, money));

    let mut g = card(setup, |e| matches!(e, Effect::Choose(Pick::Party)));
    let before = g.rent(1);
    g.act(0, Action::Pick { tile: 1 }).unwrap();
    assert_eq!(g.rent(1), before * 2);
    // Toda carta de escolher pode ser deixada de lado.
    let mut g = card(setup, |e| matches!(e, Effect::Choose(Pick::Party)));
    g.act(0, Action::Skip).unwrap();
    assert_eq!(g.phase, Phase::End);
}

#[test]
fn cupom_vale_so_no_proximo_aluguel() {
    for (share, part) in [(50, 50), (0, 0), (150, 150)] {
        let g = land(|g| {
            own(g, 1, &[13]);
            g.deeds[13].level = 3;
            g.players[0].share = share;
        }, 13);
        assert_eq!(2000 - g.players[0].money, g.rent(13) * part / 100);
        assert_eq!(g.players[0].share, 100);
    }
    // No escuro o cupom não se gasta.
    let g = land(|g| {
        own(g, 1, &[13]);
        g.deeds[13].dark = 9;
        g.players[0].share = 50;
    }, 13);
    assert_eq!((g.players[0].money, g.players[0].share), (2000, 50));
}

#[test]
fn denuncia_aposta_e_presentes() {
    let mut g = card(|_| {}, |e| matches!(e, Effect::Blame));
    assert!(g.act(0, Action::Blame { to: 0 }).is_err());
    g.act(0, Action::Blame { to: 2 }).unwrap();
    assert_eq!((g.players[2].pos, g.players[2].jail, g.phase), (JAIL, 1, Phase::End));

    let mut g = card(|_| {}, |e| matches!(e, Effect::Bet));
    let ev = g.act(0, Action::Bet { even: true }).unwrap();
    let won = (g.dice[0] + g.dice[1]) % 2 == 0;
    assert_eq!(ev[1]["won"], won);
    assert_eq!(g.players[0].money, 2000 + if won { STAKE } else { -STAKE });
    // Sem dinheiro para apostar, sai outra carta.
    let g = card(|g| g.players[0].money = 10, |e| matches!(e, Effect::Bet));
    assert_ne!(g.phase, Phase::Bet);

    let g = card(|_| {}, |e| matches!(e, Effect::ToEach(_)));
    assert_eq!(g.players.iter().map(|p| p.money).collect::<Vec<_>>(), [1950, 2025, 2025]);
    let g = card(|g| g.players[2].money = 3000, |e| matches!(e, Effect::Robin(_)));
    assert_eq!(g.players[2].money, 2850);
    let g = card(|g| own(g, 0, &[1, 13]), |e| matches!(e, Effect::Expropriate));
    assert_eq!((g.deeds[1].owner, g.players[0].money), (None, 2050));
}

#[test]
fn acao_recusada_nao_altera_nada_e_visao_nao_revela_o_futuro() {
    let mut g = game(2, 9);
    let before = g.view();
    assert!(g.act(1, Action::Roll).is_err());
    assert!(g.act(0, Action::Sell { tiles: vec![usize::MAX] }).is_err());
    assert_eq!(before, g.view());
    let v = before.as_object().unwrap();
    assert!(!v.contains_key("rng") && !v.contains_key("deck"));
}

/// Partidas inteiras entre jogadores automáticos: nenhuma trava, nenhum estado impossível.
#[test]
fn partidas_completas_terminam() {
    for (n, careful, trading) in [(6, false, false), (5, false, true), (4, false, false), (3, false, false), (2, false, false), (4, false, true), (4, true, false)] {
        let mut rounds = vec![];
        let mut why = std::collections::BTreeMap::<String, u32>::new();
        let mut kinds = std::collections::BTreeMap::<String, u32>::new();
        for seed in 0..400 {
            let mut g = game(n, seed);
            g.trading = trading;
            if careful {
                g.max_rounds = 60;
            }
            let mut steps = 0;
            while !matches!(g.phase, Phase::Over { .. }) && steps < 60_000 {
                let (p, a) = bot::choose(&mut g, careful);
                let ev = g.act(p, a.clone()).unwrap_or_else(|e| panic!("bot tentou {a:?} em {:?}: {e}", g.phase));
                for e in &ev {
                    let k = e["e"].as_str().unwrap();
                    *kinds.entry(k.into()).or_default() += 1;
                    if k == "over" {
                        *why.entry(e["why"].as_str().unwrap().into()).or_default() += 1;
                    }
                }
                assert!(g.players.iter().all(|p| p.money >= 0));
                assert!((0..SIZE).all(|t| {
                    let d = g.deeds[t];
                    d.level <= HOTEL && (d.owner.is_none() || ownable(t)) && (d.owner.is_some() || d.level == 0)
                        && d.owner.is_none_or(|o| !g.players[o].out)
                }));
                steps += 1;
            }
            assert!(steps < 60_000, "partida sem fim: semente {seed}");
            rounds.push(g.round);
        }
        rounds.sort();
        let each = |k: &str| *kinds.get(k).unwrap_or(&0) as f32 / 400.0;
        println!(
            "{n} jogadores careful={careful} negociando={trading}: rodadas p10 {} mediana {} p90 {} máx {}; fim {why:?}; por partida: disputas {:.1} (ganhas {:.1}) falências {:.1} copas {:.1} viagens {:.1} obras {:.1} negócios {:.1} fiado {:.1}",
            rounds[40], rounds[200], rounds[360], rounds[399],
            each("duel"), each("takeover"), each("out"), each("host"), each("ride"), each("build"), each("deal"), each("debt")
        );
    }
}

/// Trocar de anfitrião em qualquer ponto não muda nada do que os jogadores veem.
#[test]
fn retoma_do_estado_publico() {
    let resume = |v: &serde_json::Value, seed: u64| {
        let mut v = v.clone();
        v["seed"] = seed.to_string().into();
        Game::resume(serde_json::from_value(v).unwrap())
    };
    for seed in 0..40 {
        let mut g = game(4, seed);
        g.max_rounds = 40;
        for k in 0..4000u64 {
            let seen = g.view();
            g = resume(&seen, seed * 10_000 + k).unwrap();
            assert_eq!(g.view(), seen);
            if let Phase::Over { .. } = g.phase {
                break;
            }
            let (p, a) = bot::choose(&mut g, false);
            g.act(p, a).unwrap();
        }
        assert!(matches!(g.phase, Phase::Over { .. }));
    }
    let mut bad = game(2, 1).view();
    bad["turn"] = 7.into();
    assert!(resume(&bad, 1).is_err());
}

/// Quanto cada grupo rende e quem ganha com ele, em muitas partidas. `cargo test --release balanco -- --ignored --nocapture`
#[test]
#[ignore]
fn balanco() {
    for n in [2, 4, 6] {
        const GAMES: u64 = 1500;
        // Por grupo (shoppings no fim): investido, recebido, visitas pagas, partidas em que alguém fechou, e em que esse alguém ganhou.
        let mut stat = [[0i64; 5]; 9];
        let (mut rounds, mut whys, mut outs, mut seats) = (vec![], std::collections::BTreeMap::new(), 0, vec![0; n]);
        let mut rents: Vec<i32> = vec![];
        let mut broke_round = vec![];
        for seed in 0..GAMES {
            let mut g = Game::new(Config { players: vec!["J".into(); n], cash: 2000, max_rounds: 0, trading: false, cup_leaves: true, seed: (seed * 7919 + 13).to_string() }).unwrap();
            let first = g.turn;
            let mut closed: Vec<(usize, usize)> = vec![];
            for _ in 0..30_000 {
                let (p, a) = crate::bot::choose(&mut g, false);
                for e in g.act(p, a).unwrap() {
                    let k = |t: usize| if BOARD[t].kind == Kind::Mall { 8 } else { BOARD[t].group as usize };
                    let tile = e["tile"].as_u64().map(|t| t as usize);
                    match e["e"].as_str().unwrap() {
                        "buy" | "build" => stat[k(tile.unwrap())][0] += e["v"].as_i64().unwrap(),
                        "rent" => {
                            let v = e["v"].as_i64().unwrap();
                            stat[k(tile.unwrap())][1] += v;
                            stat[k(tile.unwrap())][2] += 1;
                            rents.push(v as i32);
                        }
                        "monopoly" => closed.push((e["p"].as_u64().unwrap() as usize, BOARD[e["tiles"][0].as_u64().unwrap() as usize].group as usize)),
                        "out" => {
                            outs += 1;
                            broke_round.push(g.round);
                        }
                        "over" => {
                            *whys.entry(e["why"].as_str().unwrap().to_string()).or_insert(0) += 1;
                            let w = e["winner"].as_u64().unwrap() as usize;
                            seats[(w + n - first) % n] += 1;
                            closed.sort();
                            closed.dedup();
                            for (p, k) in &closed {
                                stat[*k][3] += 1;
                                stat[*k][4] += (*p == w) as i64;
                            }
                        }
                        _ => {}
                    }
                }
                if let Phase::Over { .. } = g.phase {
                    break;
                }
            }
            rounds.push(g.round);
        }
        rounds.sort();
        rents.sort();
        broke_round.sort();
        let q = |v: &Vec<u32>, a: usize| v[(v.len() - 1) * a / 100];
        println!("== {n} jogadores: rodadas p10/p50/p90 {}/{}/{}; falências {:.2}/partida, a 1ª metade até a rodada {}; {whys:?}; por ordem {seats:?}", q(&rounds, 10), q(&rounds, 50), q(&rounds, 90), outs as f64 / GAMES as f64, q(&broke_round, 50));
        println!("   aluguel p50/p90/p99 {}/{}/{}", rents[rents.len() / 2], rents[rents.len() * 9 / 10], rents[rents.len() * 99 / 100]);
        for (k, s) in stat.iter().enumerate() {
            println!("   grupo {k}: retorno {:>4}%  visitas/partida {:>5.1}  fechado em {:>3}%  vence {:>3}%", s[1] * 100 / s[0].max(1), s[2] as f64 / GAMES as f64, s[3] * 100 / GAMES as i64, s[4] * 100 / s[3].max(1));
        }
    }
}
