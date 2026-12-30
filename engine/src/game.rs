//! Estado e regras da partida. Determinístico: a mesma semente e as mesmas ações dão a mesma partida.

use crate::board::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cmp::Ordering;

pub const MAX_PLAYERS: usize = 6;
const TRADES_PER_TURN: u8 = 3;
/// Terrenos em festa, com aluguel maior a partida toda.
const PARTIES: usize = 3;
/// Da 5ª Copa em diante o multiplicador da sede para de subir: 6 vezes.
const MAX_CUP: u8 = 5;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub players: Vec<String>,
    pub cash: i32,
    /// 0 = sem limite de rodadas.
    pub max_rounds: u32,
    #[serde(default)]
    pub trading: bool,
    /// Quem vende a sede da Copa perde a Copa: ela sai do terreno.
    #[serde(default)]
    pub cup_leaves: bool,
    /// Texto, para não perder precisão em JavaScript.
    pub seed: String,
}

/// O que se aproveita de `view` para retomar a partida em outra máquina.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    players: Vec<Player>,
    deeds: Vec<Deed>,
    turn: usize,
    round: u32,
    max_rounds: u32,
    phase: Phase,
    dice: [u8; 2],
    doubles: u8,
    again: bool,
    trade: Option<Trade>,
    trades_left: u8,
    #[serde(default)]
    trading: bool,
    #[serde(default)]
    cup_leaves: bool,
    #[serde(default)]
    last_cup: u8,
    /// Sorteio novo: o baralho antigo não sai de quem conduzia a partida.
    seed: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Player {
    pub name: String,
    pub money: i32,
    pub pos: usize,
    /// 0 = livre; 1 a 3 = tentativa atual de sair da Auditoria.
    pub jail: u8,
    pub passes: u8,
    /// Parou na rodoviária: na próxima jogada pode viajar em vez de lançar os dados.
    pub ticket: bool,
    /// Voltas completas. Na primeira só dá para erguer até duas casas por terreno.
    pub laps: u32,
    /// Quanto por cento do próximo aluguel vai pagar: 100, ou o que uma carta mandou.
    #[serde(default = "whole")]
    pub share: i32,
    pub out: bool,
}

fn whole() -> i32 {
    100
}

#[derive(Clone, Copy, Serialize, Deserialize)]
pub struct Deed {
    pub owner: Option<usize>,
    pub level: u8,
    /// 0, ou o número da Copa sediada aqui: a 1ª, a 2ª... Só um imóvel é sede por vez.
    pub cups: u8,
    pub party: bool,
    /// Sem luz, e sem aluguel, até começar esta rodada.
    #[serde(default)]
    pub dark: u32,
}

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize, Debug)]
#[serde(tag = "k", rename_all = "camelCase")]
pub enum Phase {
    Roll,
    Buy { tile: usize },
    Build { tile: usize },
    /// Pagou aluguel e pode disputar o imóvel com o dono, por este valor.
    Takeover { tile: usize, cost: i32 },
    /// Melhor de três nos dados: primeiro lança quem quer o imóvel, depois o dono.
    /// `wins`: rodadas de cada um, nessa ordem; `thrown`: a soma já lançada nesta rodada.
    Duel { tile: usize, cost: i32, wins: [u8; 2], thrown: Option<u8> },
    /// Escolhe a sede da Copa.
    Host,
    /// Tirou uma carta de escolher o alvo no tabuleiro.
    Pick { card: Pick },
    /// Escolhe quem vai para o Na Hora.
    Blame,
    /// Par ou ímpar.
    Bet,
    Debt { amount: i32, to: Option<usize> },
    End,
    Over { winner: usize },
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Trade {
    pub from: usize,
    pub to: usize,
    pub give: Vec<usize>,
    pub take: Vec<usize>,
    /// Positivo: quem propõe paga; negativo: quem propõe recebe.
    pub cash: i32,
}

#[derive(Clone, Deserialize, Debug)]
#[serde(tag = "a", rename_all = "camelCase")]
pub enum Action {
    Roll,
    Bail,
    UsePass,
    /// Compra o terreno já com casas; no imóvel de outro, abre a disputa e `houses` é ignorado.
    Buy {
        #[serde(default)]
        houses: u8,
    },
    Skip,
    Build { houses: u8 },
    Host { tile: usize },
    Ride { tile: usize },
    /// Alvo da carta.
    Pick { tile: usize },
    Blame { to: usize },
    Bet { even: bool },
    /// Vende imóveis inteiros ao banco pela metade do valor. Se der para quitar a dívida, já quita.
    Sell { tiles: Vec<usize> },
    Pay,
    End,
    Offer { to: usize, give: Vec<usize>, take: Vec<usize>, cash: i32 },
    Accept,
    Reject,
    Cancel,
    Resign,
}

type Res<T = ()> = Result<T, &'static str>;


#[derive(Clone)]
pub struct Game {
    pub players: Vec<Player>,
    pub deeds: Vec<Deed>,
    pub turn: usize,
    pub round: u32,
    pub max_rounds: u32,
    pub phase: Phase,
    pub dice: [u8; 2],
    pub doubles: u8,
    /// A dupla nos dados dá direito a jogar de novo.
    pub again: bool,
    pub trade: Option<Trade>,
    pub trades_left: u8,
    /// A sala permite negociar imóveis.
    pub trading: bool,
    /// Vender a sede tira a Copa do terreno.
    pub cup_leaves: bool,
    /// Número da última Copa que saiu de um terreno vendido: a contagem continua dali.
    pub last_cup: u8,
    /// Rodada em que cada jogador automático pode voltar a propor negócio.
    pub(crate) bot_wait: Vec<u32>,
    rolls: u32,
    pub(crate) deck: Vec<u8>,
    rng: u64,
    ev: Vec<Value>,
}

impl Game {
    pub fn new(cfg: Config) -> Res<Game> {
        if cfg.players.len() < 2 || cfg.players.len() > MAX_PLAYERS {
            return Err("A partida precisa de 2 a 6 jogadores.");
        }
        if !(500..=5000).contains(&cfg.cash) {
            return Err("Valor inicial inválido.");
        }
        let n = cfg.players.len();
        let mut g = Game {
            players: cfg
                .players
                .into_iter()
                .map(|name| Player { name, money: cfg.cash, pos: 0, jail: 0, passes: 0, ticket: false, laps: 0, share: 100, out: false })
                .collect(),
            deeds: vec![Deed { owner: None, level: 0, cups: 0, party: false, dark: 0 }; SIZE],
            turn: 0,
            round: 1,
            max_rounds: cfg.max_rounds,
            phase: Phase::Roll,
            dice: [0, 0],
            doubles: 0,
            again: false,
            trade: None,
            trades_left: TRADES_PER_TURN,
            trading: cfg.trading,
            cup_leaves: cfg.cup_leaves,
            last_cup: 0,
            bot_wait: vec![0; n],
            rolls: 0,
            deck: vec![],
            rng: cfg.seed.parse().map_err(|_| "Semente inválida.")?,
            ev: vec![],
        };
        g.turn = g.below(n as u32) as usize;
        // Quem joga depois encontra menos terreno livre: começa com um pouco mais.
        for k in 1..n {
            let p = (g.turn + k) % n;
            g.players[p].money += k as i32 * cfg.cash * HEADSTART / 100;
        }
        let mut lots: Vec<usize> = (0..SIZE).filter(|&t| BOARD[t].kind == Kind::Lot).collect();
        for _ in 0..PARTIES {
            let k = g.below(lots.len() as u32) as usize;
            g.deeds[lots.swap_remove(k)].party = true;
        }
        Ok(g)
    }

    /// Continua do estado público. O baralho é embaralhado de novo.
    pub fn resume(s: Saved) -> Res<Game> {
        let n = s.players.len();
        let tile = |t: usize| t < SIZE;
        let phase = match s.phase {
            Phase::Buy { tile: t } | Phase::Build { tile: t } | Phase::Takeover { tile: t, .. } => tile(t),
            Phase::Duel { tile: t, wins, .. } => tile(t) && s.deeds.get(t).is_some_and(|d| d.owner.is_some()) && wins[0] < 2 && wins[1] < 2,
            Phase::Debt { to, .. } => to.is_none_or(|p| p < n),
            Phase::Over { winner } => winner < n,
            _ => true,
        };
        let trade = s.trade.as_ref().is_none_or(|t| t.from < n && t.to < n && t.give.iter().chain(&t.take).all(|&i| tile(i)));
        let sound = (2..=MAX_PLAYERS).contains(&n)
            && s.turn < n
            && s.deeds.len() == SIZE
            && s.deeds.iter().all(|d| d.owner.is_none_or(|p| p < n) && d.level <= HOTEL)
            && s.players.iter().all(|p| tile(p.pos));
        if !(phase && trade && sound) {
            return Err("Partida salva inválida.");
        }
        Ok(Game {
            players: s.players,
            deeds: s.deeds,
            turn: s.turn,
            round: s.round,
            max_rounds: s.max_rounds,
            phase: s.phase,
            dice: s.dice,
            doubles: s.doubles,
            again: s.again,
            trade: s.trade,
            trades_left: s.trades_left,
            trading: s.trading,
            cup_leaves: s.cup_leaves,
            last_cup: s.last_cup,
            bot_wait: vec![s.round + 1; n],
            // Só varia a semente visual dos dados.
            rolls: s.round * 8 + s.turn as u32,
            deck: vec![],
            rng: s.seed.parse().map_err(|_| "Semente inválida.")?,
            ev: vec![],
        })
    }

    fn next(&mut self) -> u64 {
        self.rng = self.rng.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.rng;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn below(&mut self, n: u32) -> u32 {
        (((self.next() >> 32) * n as u64) >> 32) as u32
    }

    // ---- consultas ----

    pub fn owns_group(&self, p: usize, t: usize) -> bool {
        siblings(t).all(|i| self.deeds[i].owner == Some(p))
    }

    /// Quanto a Copa de número `n` multiplica o aluguel da sede: 2 vezes na 1ª e uma a mais a cada nova.
    fn cup(n: u8) -> i32 {
        1 + n.min(MAX_CUP) as i32
    }

    /// Número da próxima Copa.
    fn next_cup(&self) -> u8 {
        self.deeds.iter().map(|d| d.cups).max().unwrap_or(0).max(self.last_cup).saturating_add(1)
    }

    /// `tile` foi vendido por `p`. Se a sala pede, a Copa sai dele; o multiplicador segue para a próxima sede.
    fn sold(&mut self, p: usize, tile: usize) {
        if self.cup_leaves && self.deeds[tile].cups > 0 {
            self.last_cup = self.deeds[tile].cups;
            self.deeds[tile].cups = 0;
            self.ev.push(json!({"e":"cupLeft","p":p,"tile":tile,"boost":Self::cup(self.next_cup())}));
        }
    }

    /// Multiplicador de aluguel por festa e Copa.
    pub fn boost(&self, t: usize) -> i32 {
        let d = self.deeds[t];
        d.party as i32 + Self::cup(d.cups)
    }

    pub fn rent(&self, t: usize) -> i32 {
        let d = self.deeds[t];
        let Some(o) = d.owner else { return 0 };
        if d.dark > self.round {
            return 0;
        }
        let b = &BOARD[t];
        let base = if b.kind == Kind::Mall {
            b.rent[siblings(t).filter(|&i| self.deeds[i].owner == Some(o)).count() - 1]
        } else {
            b.rent[d.level as usize] * if self.owns_group(o, t) { 2 } else { 1 }
        };
        base * self.boost(t)
    }

    /// Terreno mais construções.
    pub fn value(&self, t: usize) -> i32 {
        BOARD[t].price + self.deeds[t].level as i32 * BOARD[t].build
    }

    /// Quanto o jogador levanta vendendo tudo ao banco.
    pub fn liquid(&self, p: usize) -> i32 {
        self.held(p).map(|i| self.value(i) / 2).sum()
    }

    pub fn net(&self, p: usize) -> i32 {
        self.players[p].money + self.held(p).map(|i| self.value(i)).sum::<i32>()
    }

    /// Maior nível que pode ser erguido agora neste terreno, com casas compradas de uma vez.
    /// O hotel exige voltar a um terreno que já tem três casas.
    pub fn cap(&self, p: usize, t: usize) -> u8 {
        if BOARD[t].kind != Kind::Lot {
            return 0;
        }
        match self.deeds[t].level {
            3 | HOTEL => HOTEL,
            _ if self.players[p].laps == 0 => 2,
            _ => 3,
        }
    }

    /// Preço para tomar o imóvel depois de pagar o aluguel. Shoppings e hotéis não podem ser tomados.
    pub fn takeover(&self, t: usize) -> Option<i32> {
        (BOARD[t].kind == Kind::Lot && self.deeds[t].level < HOTEL).then(|| self.value(t) * 2)
    }

    pub fn can_host(&self, p: usize, t: usize) -> bool {
        self.deeds[t].owner == Some(p)
    }

    pub fn can_ride(&self, p: usize, t: usize) -> bool {
        t < SIZE && ownable(t) && self.deeds[t].owner.is_none_or(|o| o == p)
    }

    /// Imóvel de outro jogador em que o da vez acabou de cair: o único que ele pode negociar.
    pub fn deal(&self) -> Option<usize> {
        let p = self.turn;
        let t = self.players[p].pos;
        let landed = match self.phase {
            Phase::End | Phase::Takeover { .. } => true,
            // Tirou dupla e vai jogar de novo; no começo do turno ainda não caiu em lugar nenhum.
            Phase::Roll => self.doubles > 0,
            _ => false,
        };
        let open = self.trading && landed && self.trade.is_none() && self.trades_left > 0;
        (open && self.deeds[t].owner.is_some_and(|o| o != p)).then_some(t)
    }

    /// Conjuntos que dão vitória imediata a quem tiver todos: (nome, faltando).
    pub fn goals(&self, p: usize) -> Vec<(&'static str, Vec<usize>)> {
        let missing = |it: &mut dyn Iterator<Item = usize>| it.filter(|&i| self.deeds[i].owner != Some(p)).collect::<Vec<_>>();
        let mut out = vec![("malls", missing(&mut (0..SIZE).filter(|&i| BOARD[i].kind == Kind::Mall)))];
        out.extend((0..4).map(|s| ("side", missing(&mut side(s)))));
        let mut groups: Vec<Vec<usize>> =
            (0..8).map(|g| missing(&mut (0..SIZE).filter(|&i| BOARD[i].group == g))).collect();
        groups.sort_by_key(|g| g.len());
        out.push(("groups", groups[..3].concat()));
        out
    }

    pub fn held(&self, p: usize) -> impl Iterator<Item = usize> + '_ {
        (0..SIZE).filter(move |&i| self.deeds[i].owner == Some(p))
    }

    /// Quem precisa agir agora.
    pub fn actor(&self) -> usize {
        match (&self.trade, self.phase) {
            (Some(t), _) => t.to,
            (None, Phase::Duel { tile, thrown: Some(_), .. }) => self.deeds[tile].owner.unwrap(),
            _ => self.turn,
        }
    }

    // ---- ações ----

    /// Aplica a ação ou devolve o motivo da recusa, sem alterar o estado nesse caso.
    pub fn act(&mut self, p: usize, a: Action) -> Result<Vec<Value>, &'static str> {
        let backup = self.clone();
        self.ev.clear();
        match self.dispatch(p, a) {
            Ok(()) => Ok(std::mem::take(&mut self.ev)),
            Err(e) => {
                *self = backup;
                Err(e)
            }
        }
    }

    fn dispatch(&mut self, p: usize, a: Action) -> Res {
        if p >= self.players.len() || self.players[p].out {
            return Err("Você não está nesta partida.");
        }
        if let Phase::Over { .. } = self.phase {
            return Err("A partida acabou.");
        }
        if let Action::Resign = a {
            self.trade = None;
            // Desistir não perdoa a dívida que estava na mesa.
            match self.phase {
                Phase::Debt { amount, to } if p == self.turn => self.go_out(p, to, amount),
                _ => self.go_out(p, None, 0),
            }
            return Ok(());
        }
        if self.trade.is_some() {
            return self.answer(p, a);
        }
        if p != self.actor() {
            return Err("Não é a sua vez.");
        }
        match (a, self.phase) {
            (Action::Roll, Phase::Roll) => self.roll(),
            (Action::Roll, Phase::Duel { tile, cost, wins, thrown }) => self.clash(tile, cost, wins, thrown),
            (Action::Bail, Phase::Roll) if self.players[p].jail > 0 => {
                if self.players[p].money < BAIL {
                    return Err("Dinheiro insuficiente.");
                }
                self.players[p].money -= BAIL;
                self.players[p].jail = 0;
                self.ev.push(json!({"e":"free","p":p,"how":"bail","v":BAIL}));
            }
            (Action::UsePass, Phase::Roll) if self.players[p].jail > 0 => {
                if self.players[p].passes == 0 {
                    return Err("Você não tem passe.");
                }
                self.players[p].passes -= 1;
                self.players[p].jail = 0;
                self.ev.push(json!({"e":"free","p":p,"how":"pass"}));
            }
            (Action::Buy { houses }, Phase::Buy { tile }) => {
                if houses > self.cap(p, tile) {
                    return Err("Não dá para erguer tantas casas agora.");
                }
                let v = BOARD[tile].price + houses as i32 * BOARD[tile].build;
                self.spend(p, v)?;
                self.deeds[tile].owner = Some(p);
                self.deeds[tile].level = houses;
                self.ev.push(json!({"e":"buy","p":p,"tile":tile,"level":houses,"v":v}));
                self.crown(p, &[tile]);
                self.settle();
                self.check_goals(p);
            }
            (Action::Buy { .. }, Phase::Takeover { tile, cost }) => {
                if self.players[p].money < cost {
                    return Err("Dinheiro insuficiente.");
                }
                self.ev.push(json!({"e":"duel","p":p,"to":self.deeds[tile].owner,"tile":tile,"v":cost}));
                self.phase = Phase::Duel { tile, cost, wins: [0, 0], thrown: None };
            }
            (Action::Skip, Phase::Buy { tile }) => {
                self.ev.push(json!({"e":"skip","p":p,"tile":tile}));
                self.settle();
            }
            (Action::Skip, Phase::Build { .. } | Phase::Takeover { .. } | Phase::Host | Phase::Pick { .. } | Phase::Blame | Phase::Bet) => self.settle(),
            (Action::Build { houses }, Phase::Build { tile }) => {
                let level = self.deeds[tile].level;
                if houses == 0 || houses > self.cap(p, tile) - level {
                    return Err("Não dá para erguer tantas casas agora.");
                }
                let v = houses as i32 * BOARD[tile].build;
                self.spend(p, v)?;
                self.deeds[tile].level += houses;
                self.ev.push(json!({"e":"build","p":p,"tile":tile,"level":level + houses,"v":v}));
                self.settle();
            }
            (Action::Host { tile }, Phase::Host) => {
                if tile >= SIZE || !self.can_host(p, tile) {
                    return Err("Escolha um imóvel seu.");
                }
                self.spend(p, HOSTING)?;
                let n = self.next_cup();
                let from = self.deeds.iter().position(|d| d.cups > 0);
                self.deeds.iter_mut().for_each(|d| d.cups = 0);
                self.deeds[tile].cups = n;
                self.ev.push(json!({"e":"host","p":p,"tile":tile,"from":from,"boost":Self::cup(n),"v":HOSTING}));
                self.settle();
            }
            (Action::Pick { tile }, Phase::Pick { card }) => {
                if tile >= SIZE || !self.can_pick(p, card, tile) {
                    return Err("Esse imóvel não serve para esta carta.");
                }
                self.strike(card, tile);
                self.settle();
            }
            (Action::Blame { to }, Phase::Blame) => {
                if !self.can_blame(p, to) {
                    return Err("Escolha um adversário que não esteja no Na Hora.");
                }
                self.lock(to);
                self.settle();
            }
            (Action::Bet { even }, Phase::Bet) => {
                let (a, b) = self.throw(p, true);
                let won = ((a + b) % 2 == 0) == even;
                self.players[p].money += if won { STAKE } else { -STAKE };
                self.ev.push(json!({"e":"bet","p":p,"even":even,"won":won,"v":STAKE}));
                self.settle();
            }
            (Action::Ride { tile }, Phase::Roll) if self.players[p].ticket => {
                if !self.can_ride(p, tile) {
                    return Err("Viaje para um imóvel livre ou seu.");
                }
                self.spend(p, FARE)?;
                self.players[p].ticket = false;
                let from = self.players[p].pos;
                self.players[p].pos = tile;
                self.ev.push(json!({"e":"ride","p":p,"from":from,"tile":tile,"v":FARE}));
                if tile < from {
                    self.salary();
                }
                self.again = false;
                self.land();
            }
            (Action::Sell { tiles }, Phase::Debt { amount, to }) => {
                if tiles.is_empty() || (0..tiles.len()).any(|k| tiles[..k].contains(&tiles[k])) {
                    return Err("Escolha os imóveis que quer vender.");
                }
                if tiles.iter().any(|&t| t >= SIZE || self.deeds[t].owner != Some(p)) {
                    return Err("Esse imóvel não é seu.");
                }
                for tile in tiles {
                    let v = self.value(tile) / 2;
                    self.players[p].money += v;
                    self.deeds[tile].owner = None;
                    self.deeds[tile].level = 0;
                    self.ev.push(json!({"e":"sell","p":p,"tile":tile,"v":v}));
                    self.sold(p, tile);
                }
                if self.players[p].money >= amount {
                    self.settle_debt(p, to, amount);
                }
            }
            (Action::Pay, Phase::Debt { amount, to }) => {
                if self.players[p].money < amount {
                    return Err("Ainda falta dinheiro. Venda um imóvel.");
                }
                self.settle_debt(p, to, amount);
            }
            (Action::Offer { to, give, take, cash }, _) => {
                if !self.trading {
                    return Err("Nesta sala não se negocia.");
                }
                if self.trades_left == 0 {
                    return Err("Limite de propostas deste turno atingido.");
                }
                if self.deal().is_none_or(|t| take != [t] || self.deeds[t].owner != Some(to)) {
                    return Err("Só dá para negociar o imóvel em que você caiu, com o dono dele.");
                }
                let t = Trade { from: p, to, give, take, cash };
                self.check_trade(&t)?;
                self.trades_left -= 1;
                self.ev.push(json!({"e":"offer","p":p,"to":to}));
                self.trade = Some(t);
            }
            (Action::End, Phase::End) => self.next_turn(),
            _ => return Err("Essa ação não é possível agora."),
        }
        Ok(())
    }

    fn check_trade(&self, t: &Trade) -> Res {
        if t.to >= self.players.len() || t.to == t.from || self.players[t.to].out {
            return Err("Escolha outro jogador da partida.");
        }
        if t.give.is_empty() && t.take.is_empty() {
            return Err("Inclua ao menos uma propriedade no negócio.");
        }
        for (list, owner) in [(&t.give, t.from), (&t.take, t.to)] {
            for (n, &i) in list.iter().enumerate() {
                if i >= SIZE || self.deeds[i].owner != Some(owner) || list[..n].contains(&i) {
                    return Err("A lista de propriedades mudou. Refaça a proposta.");
                }
            }
        }
        if !(-1_000_000..=1_000_000).contains(&t.cash) {
            return Err("Valor inválido.");
        }
        if self.players[t.from].money < t.cash || self.players[t.to].money < -t.cash {
            return Err("Um dos lados não tem esse dinheiro.");
        }
        Ok(())
    }

    fn answer(&mut self, p: usize, a: Action) -> Res {
        let t = self.trade.clone().unwrap();
        match a {
            Action::Accept if p == t.to => {
                self.check_trade(&t)?;
                self.players[t.from].money -= t.cash;
                self.players[t.to].money += t.cash;
                for &i in &t.give {
                    self.deeds[i].owner = Some(t.to);
                }
                for &i in &t.take {
                    self.deeds[i].owner = Some(t.from);
                }
                self.ev.push(json!({"e":"deal","p":t.from,"to":t.to,"give":t.give,"take":t.take,"cash":t.cash}));
                t.give.iter().for_each(|&i| self.sold(t.from, i));
                t.take.iter().for_each(|&i| self.sold(t.to, i));
                self.crown(t.from, &t.take);
                self.crown(t.to, &t.give);
                self.trade = None;
                if let Phase::Takeover { .. } = self.phase {
                    self.settle();
                }
                self.check_goals(t.from);
                if !matches!(self.phase, Phase::Over { .. }) {
                    self.check_goals(t.to);
                }
            }
            Action::Reject if p == t.to => self.ev.push(json!({"e":"noDeal","p":t.from,"to":t.to})),
            Action::Cancel if p == t.from => self.ev.push(json!({"e":"withdrawn","p":t.from,"to":t.to})),
            _ => return Err("Há uma proposta esperando resposta."),
        }
        self.trade = None;
        Ok(())
    }

    fn spend(&mut self, p: usize, v: i32) -> Res {
        if self.players[p].money < v {
            return Err("Dinheiro insuficiente.");
        }
        self.players[p].money -= v;
        Ok(())
    }

    /// Anuncia o monopólio de cada grupo de cor que `p` acabou de fechar com estes imóveis.
    fn crown(&mut self, p: usize, got: &[usize]) {
        let mut done: Vec<i8> = vec![];
        for &t in got {
            let group = BOARD[t].group;
            if BOARD[t].kind == Kind::Lot && !done.contains(&group) && self.owns_group(p, t) {
                done.push(group);
                self.ev.push(json!({"e":"monopoly","p":p,"tiles":siblings(t).collect::<Vec<_>>()}));
            }
        }
    }

    fn check_goals(&mut self, p: usize) {
        if let Some((why, _)) = self.goals(p).into_iter().find(|(_, missing)| missing.is_empty()) {
            self.finish(p, why);
        }
    }

    fn salary(&mut self) {
        let p = self.turn;
        self.players[p].money += SALARY;
        self.players[p].laps += 1;
        self.ev.push(json!({"e":"salary","p":p,"v":SALARY}));
    }

    /// Sorteia os dois dados e registra o lance de `p`.
    fn settle_debt(&mut self, p: usize, to: Option<usize>, amount: i32) {
        self.transfer(p, to, amount);
        self.ev.push(json!({"e":"paid","p":p,"to":to,"v":amount}));
        self.settle();
    }

    fn throw(&mut self, p: usize, duel: bool) -> (u8, u8) {
        let (a, b) = (self.below(6) as u8 + 1, self.below(6) as u8 + 1);
        self.dice = [a, b];
        self.rolls += 1;
        // A semente visual vem só do que já é público, para não revelar os próximos lances.
        let s = self.rolls * 977 + a as u32 * 31 + b as u32 * 7;
        self.ev.push(json!({"e":"dice","p":p,"a":a,"b":b,"s":s,"duel":duel}));
        (a, b)
    }

    /// Um lance da disputa. A maior soma leva a rodada, empate repete, e quem ganha duas fica com o imóvel.
    fn clash(&mut self, tile: usize, cost: i32, mut wins: [u8; 2], thrown: Option<u8>) {
        let (p, owner) = (self.turn, self.deeds[tile].owner.unwrap());
        let (a, b) = self.throw(self.actor(), true);
        let Some(mine) = thrown else {
            self.phase = Phase::Duel { tile, cost, wins, thrown: Some(a + b) };
            return;
        };
        let won = match mine.cmp(&(a + b)) {
            Ordering::Greater => Some(p),
            Ordering::Less => Some(owner),
            Ordering::Equal => None,
        };
        if let Some(w) = won {
            wins[(w != p) as usize] += 1;
        }
        self.ev.push(json!({"e":"clash","p":p,"to":owner,"won":won,"sums":[mine, a + b],"wins":wins}));
        self.phase = Phase::Duel { tile, cost, wins, thrown: None };
        if wins[0] == 2 {
            self.players[p].money -= cost;
            self.players[owner].money += cost;
            self.deeds[tile].owner = Some(p);
            self.ev.push(json!({"e":"takeover","p":p,"to":owner,"tile":tile,"v":cost}));
            self.crown(p, &[tile]);
            self.settle();
            self.check_goals(p);
        } else if wins[1] == 2 {
            self.ev.push(json!({"e":"kept","p":owner,"to":p,"tile":tile}));
            self.settle();
        }
    }

    fn roll(&mut self) {
        let p = self.turn;
        self.players[p].ticket = false;
        let (a, b) = self.throw(p, false);
        let double = a == b;
        self.again = false;

        if self.players[p].jail > 0 {
            if double {
                self.players[p].jail = 0;
                self.ev.push(json!({"e":"free","p":p,"how":"double"}));
            } else if self.players[p].jail < 3 {
                self.players[p].jail += 1;
                self.ev.push(json!({"e":"stay","p":p}));
                self.phase = Phase::End;
                return;
            } else {
                // Terceira tentativa: a senha foi chamada.
                self.players[p].jail = 0;
                self.ev.push(json!({"e":"free","p":p,"how":"third"}));
            }
        } else if double {
            self.doubles += 1;
            if self.doubles == 3 {
                self.arrest();
                return;
            }
            self.again = true;
        }
        self.advance((a + b) as usize);
    }

    fn advance(&mut self, n: usize) {
        let p = self.turn;
        let from = self.players[p].pos;
        let to = (from + n) % SIZE;
        self.players[p].pos = to;
        self.ev.push(json!({"e":"move","p":p,"from":from,"n":n}));
        if from + n >= SIZE {
            self.salary();
        }
        self.land();
    }

    fn arrest(&mut self) {
        self.lock(self.turn);
        self.again = false;
        self.phase = Phase::End;
    }

    fn lock(&mut self, p: usize) {
        let from = self.players[p].pos;
        self.players[p].pos = JAIL;
        self.players[p].jail = 1;
        self.players[p].ticket = false;
        self.ev.push(json!({"e":"jail","p":p,"from":from}));
    }

    // ---- cartas de Sorte ou Azar ----

    pub fn can_blame(&self, p: usize, to: usize) -> bool {
        to != p && self.players.get(to).is_some_and(|o| !o.out && o.jail == 0)
    }

    /// Dá para usar esta carta neste imóvel?
    pub fn can_pick(&self, p: usize, card: Pick, t: usize) -> bool {
        let d = self.deeds[t];
        let lot = BOARD[t].kind == Kind::Lot;
        let (mine, theirs) = (d.owner == Some(p), d.owner.is_some_and(|o| o != p));
        match card {
            Pick::Quake => theirs && lot && d.level < HOTEL,
            Pick::Fire => theirs && d.level > 0,
            Pick::Dark => theirs && d.dark <= self.round,
            Pick::House => mine && lot && d.level < self.cap(p, t).min(HOTEL - 1),
            Pick::Party => mine && lot && !d.party,
        }
    }

    fn picks(&self, p: usize, card: Pick) -> Vec<usize> {
        (0..SIZE).filter(|&t| self.can_pick(p, card, t)).collect()
    }

    /// Efeito de uma carta sobre um imóvel.
    fn strike(&mut self, card: Pick, tile: usize) {
        let p = self.turn;
        let to = self.deeds[tile].owner;
        let round = self.round;
        let d = &mut self.deeds[tile];
        match card {
            Pick::Quake => {
                d.owner = None;
                d.level = 0;
                d.dark = 0;
                self.ev.push(json!({"e":"quake","p":p,"to":to,"tile":tile}));
            }
            Pick::Fire => {
                d.level -= 1;
                self.ev.push(json!({"e":"fire","p":p,"to":to,"tile":tile,"level":d.level}));
            }
            Pick::Dark => {
                d.dark = round + DARK;
                self.ev.push(json!({"e":"dark","p":p,"to":to,"tile":tile,"v":DARK}));
            }
            Pick::House => {
                d.level += 1;
                self.ev.push(json!({"e":"build","p":p,"tile":tile,"level":d.level,"v":0}));
            }
            Pick::Party => {
                d.party = true;
                self.ev.push(json!({"e":"party","p":p,"tile":tile}));
            }
        }
    }

    /// Mais rico e mais pobre em dinheiro vivo, se houver diferença.
    fn extremes(&self) -> Option<(usize, usize)> {
        let alive = || (0..self.players.len()).filter(|&i| !self.players[i].out);
        let rich = alive().max_by_key(|&i| self.players[i].money)?;
        let poor = alive().min_by_key(|&i| self.players[i].money)?;
        (self.players[rich].money > self.players[poor].money).then_some((rich, poor))
    }

    fn rivals(&self) -> Vec<usize> {
        (0..self.players.len()).filter(|&o| o != self.turn && !self.players[o].out).collect()
    }

    /// Terreno que uma carta de azar atinge.
    fn victim(&mut self, fx: Effect) -> Option<usize> {
        let p = self.turn;
        match fx {
            Effect::Quake => {
                let all: Vec<usize> = (0..SIZE).filter(|&t| BOARD[t].kind == Kind::Lot && self.deeds[t].owner.is_some() && self.deeds[t].level < HOTEL).collect();
                (!all.is_empty()).then(|| all[self.below(all.len() as u32) as usize])
            }
            Effect::Fire => self.held(p).filter(|&t| self.deeds[t].level > 0).max_by_key(|&t| self.value(t)),
            Effect::Dark => self.held(p).filter(|&t| self.deeds[t].dark <= self.round).max_by_key(|&t| self.rent(t)),
            Effect::Expropriate => self.held(p).filter(|&t| BOARD[t].kind == Kind::Lot && self.deeds[t].level == 0).min_by_key(|&t| BOARD[t].price),
            _ => None,
        }
    }

    /// A carta faz alguma coisa agora? As que não fazem ficam no monte.
    fn works(&mut self, fx: Effect) -> bool {
        let p = self.turn;
        match fx {
            Effect::Choose(card) => !self.picks(p, card).is_empty(),
            Effect::Blame => (0..self.players.len()).any(|o| self.can_blame(p, o)),
            Effect::Bet => self.players[p].money >= STAKE,
            Effect::ToEach(x) => self.players[p].money >= x * self.rivals().len() as i32,
            Effect::Robin(_) => self.extremes().is_some(),
            Effect::Share(_) => self.players[p].share == 100,
            Effect::Repairs(..) => self.held(p).any(|t| self.deeds[t].level > 0),
            Effect::Quake | Effect::Fire | Effect::Dark | Effect::Expropriate => self.victim(fx).is_some(),
            _ => true,
        }
    }

    fn land(&mut self) {
        let p = self.turn;
        let t = self.players[p].pos;
        let b = &BOARD[t];
        match b.kind {
            Kind::Start => self.settle(),
            Kind::Jail => self.arrest(),
            Kind::Station => {
                self.players[p].ticket = true;
                self.ev.push(json!({"e":"ticket","p":p}));
                // A escolha é só na próxima vez: a dupla não dá outro lance aqui.
                self.again = false;
                self.settle();
            }
            Kind::Cup => {
                if self.players[p].money >= HOSTING && (0..SIZE).any(|i| self.can_host(p, i)) {
                    self.phase = Phase::Host;
                } else {
                    self.settle();
                }
            }
            Kind::Tax => {
                let v = self.net(p) / 10;
                self.ev.push(json!({"e":"tax","p":p,"tile":t,"v":v}));
                self.charge(v, None);
            }
            Kind::Luck => self.draw(),
            Kind::Lot | Kind::Mall => match self.deeds[t].owner {
                None if self.players[p].money < b.price => {
                    self.ev.push(json!({"e":"skip","p":p,"tile":t,"short":true}));
                    self.settle();
                }
                None => self.phase = Phase::Buy { tile: t },
                Some(o) if o == p => {
                    if self.cap(p, t) > self.deeds[t].level && self.players[p].money >= b.build {
                        self.phase = Phase::Build { tile: t };
                    } else {
                        self.settle();
                    }
                }
                Some(o) => {
                    let full = self.rent(t);
                    // Sem luz não há aluguel, e a carta fica guardada para o próximo.
                    let share = if full > 0 { std::mem::replace(&mut self.players[p].share, 100) } else { 100 };
                    let v = full * share / 100;
                    self.ev.push(json!({"e":"rent","p":p,"to":o,"tile":t,"v":v,"share":share}));
                    if self.charge(v, Some(o)) {
                        if let Some(cost) = self.takeover(t).filter(|&c| c <= self.players[p].money) {
                            // `settle` já consumiu o direito de jogar de novo: devolve.
                            self.again = self.phase == Phase::Roll;
                            self.phase = Phase::Takeover { tile: t, cost };
                        }
                    }
                }
            },
        }
    }

    fn draw(&mut self) {
        let p = self.turn;
        let top = |g: &mut Self| (0..g.deck.len()).rev().find(|&k| g.works(CARDS[g.deck[k] as usize].1));
        let k = top(self).unwrap_or_else(|| {
            // Acabou o monte, ou só restam cartas que agora não fazem nada: embaralha tudo de novo.
            self.deck = (0..CARDS.len() as u8).collect();
            for i in (1..self.deck.len()).rev() {
                let j = self.below(i as u32 + 1) as usize;
                self.deck.swap(i, j);
            }
            top(self).unwrap()
        });
        let card = self.deck.remove(k) as usize;
        let (text, fx) = CARDS[card];
        let pos = self.players[p].pos;
        let mut v = 0;
        match fx {
            Effect::Cash(x) => v = x,
            Effect::FromEach(x) => {
                for o in 0..self.players.len() {
                    if o != p && !self.players[o].out {
                        let part = x.min(self.players[o].money);
                        self.players[o].money -= part;
                        v += part;
                    }
                }
            }
            Effect::Repairs(house, hotel) => {
                v = -self
                    .held(p)
                    .map(|i| match self.deeds[i].level {
                        HOTEL => hotel,
                        n => n as i32 * house,
                    })
                    .sum::<i32>()
            }
            Effect::ToEach(x) => v = -x * self.rivals().len() as i32,
            _ => {}
        }
        let art = match fx {
            Effect::Quake | Effect::Choose(Pick::Quake) => "quake",
            Effect::Fire | Effect::Choose(Pick::Fire) => "fire",
            Effect::Dark | Effect::Choose(Pick::Dark) => "dark",
            Effect::Choose(Pick::House) => "house",
            Effect::Choose(Pick::Party) => "party",
            Effect::Share(_) => "coupon",
            Effect::Blame | Effect::Jail => "queue",
            Effect::Bet => "bet",
            _ => "luck",
        };
        self.ev.push(json!({"e":"card","p":p,"good":card < GOOD,"text":text,"v":v,"art":art}));
        match fx {
            Effect::GoTo(t) => self.advance((t + SIZE - pos) % SIZE),
            Effect::NextMall => {
                let n = (1..SIZE).find(|n| BOARD[(pos + n) % SIZE].kind == Kind::Mall).unwrap();
                self.advance(n);
            }
            Effect::Back(n) => {
                self.players[p].pos = (pos + SIZE - n) % SIZE;
                self.ev.push(json!({"e":"move","p":p,"from":pos,"n":-(n as i32)}));
                self.land();
            }
            Effect::Jail => self.arrest(),
            Effect::Pass => {
                self.players[p].passes += 1;
                self.settle();
            }
            Effect::Share(n) => {
                self.players[p].share = n;
                self.settle();
            }
            Effect::Choose(card) => self.phase = Phase::Pick { card },
            Effect::Blame => self.phase = Phase::Blame,
            Effect::Bet => self.phase = Phase::Bet,
            Effect::ToEach(x) => {
                let to = self.rivals();
                self.players[p].money += v;
                to.iter().for_each(|&o| self.players[o].money += x);
                self.ev.push(json!({"e":"gift","p":p,"to":to,"v":x}));
                self.settle();
            }
            Effect::Robin(x) => {
                if let Some((rich, poor)) = self.extremes() {
                    let v = x.min(self.players[rich].money);
                    self.players[rich].money -= v;
                    self.players[poor].money += v;
                    self.ev.push(json!({"e":"gift","p":rich,"to":[poor],"v":v}));
                }
                self.settle();
            }
            Effect::Quake | Effect::Fire | Effect::Dark => {
                if let Some(t) = self.victim(fx) {
                    self.strike(match fx { Effect::Quake => Pick::Quake, Effect::Fire => Pick::Fire, _ => Pick::Dark }, t);
                }
                self.settle();
            }
            Effect::Expropriate => {
                if let Some(tile) = self.victim(fx) {
                    let v = BOARD[tile].price;
                    self.players[p].money += v;
                    self.deeds[tile].owner = None;
                    self.ev.push(json!({"e":"sell","p":p,"tile":tile,"v":v,"forced":true}));
                    self.sold(p, tile);
                }
                self.settle();
            }
            _ if v < 0 => {
                self.charge(-v, None);
            }
            _ => {
                self.players[p].money += v;
                self.settle();
            }
        }
    }

    fn transfer(&mut self, p: usize, to: Option<usize>, v: i32) {
        self.players[p].money -= v;
        if let Some(o) = to {
            self.players[o].money += v;
        }
    }

    /// Cobra o jogador da vez. Devolve se pagou na hora.
    fn charge(&mut self, v: i32, to: Option<usize>) -> bool {
        let p = self.turn;
        let money = self.players[p].money;
        if money >= v {
            self.transfer(p, to, v);
            self.settle();
            return true;
        }
        if money + self.liquid(p) < v {
            self.go_out(p, to, v);
        } else {
            self.ev.push(json!({"e":"debt","p":p,"to":to,"v":v}));
            self.phase = Phase::Debt { amount: v, to };
        }
        false
    }

    /// Fim da resolução da casa: joga de novo se tirou dupla.
    fn settle(&mut self) {
        self.phase = if self.again { Phase::Roll } else { Phase::End };
        self.again = false;
    }

    /// Falência ou desistência. Tudo é vendido ao banco e o credor recebe o que der, até o valor
    /// devido; o que faltar é prejuízo dele.
    fn go_out(&mut self, p: usize, to: Option<usize>, owed: i32) {
        let paid = if to.is_some() { owed.min(self.players[p].money + self.liquid(p)) } else { 0 };
        let held: Vec<usize> = self.held(p).collect();
        for &t in &held {
            self.deeds[t].owner = None;
            self.deeds[t].level = 0;
        }
        if let Some(o) = to {
            self.players[o].money += paid;
        }
        let pl = &mut self.players[p];
        pl.money = 0;
        pl.out = true;
        pl.jail = 0;
        self.ev.push(json!({"e":"out","p":p,"to":to,"v":paid,"owed":owed}));
        held.into_iter().for_each(|t| self.sold(p, t));
        // O imóvel em disputa voltou ao banco.
        if matches!(self.phase, Phase::Takeover { tile, .. } | Phase::Duel { tile, .. } if self.deeds[tile].owner.is_none()) {
            self.settle();
        }
        // Dívida com quem saiu passa a ser com o banco.
        if let Phase::Debt { to, .. } = &mut self.phase {
            if *to == Some(p) {
                *to = None;
            }
        }

        let alive: Vec<usize> = (0..self.players.len()).filter(|&i| !self.players[i].out).collect();
        if alive.len() == 1 {
            self.finish(alive[0], "last");
            return;
        }
        if p == self.turn && !matches!(self.phase, Phase::Over { .. }) {
            self.next_turn();
        }
    }

    fn finish(&mut self, winner: usize, why: &str) {
        self.phase = Phase::Over { winner };
        self.ev.push(json!({"e":"over","winner":winner,"why":why}));
    }

    fn next_turn(&mut self) {
        let n = self.players.len();
        loop {
            self.turn = (self.turn + 1) % n;
            if self.turn == 0 {
                self.round += 1;
            }
            if !self.players[self.turn].out {
                break;
            }
        }
        if self.max_rounds > 0 && self.round > self.max_rounds {
            self.round = self.max_rounds;
            let best = (0..n).filter(|&i| !self.players[i].out).max_by_key(|&i| self.net(i)).unwrap();
            self.finish(best, "rounds");
            return;
        }
        self.phase = Phase::Roll;
        self.doubles = 0;
        self.again = false;
        self.trades_left = TRADES_PER_TURN;
        self.ev.push(json!({"e":"turn","p":self.turn,"round":self.round}));
    }

    /// Estado público. O baralho e o gerador de sorteios ficam de fora: revelariam o futuro.
    pub fn view(&self) -> Value {
        let list = |f: &dyn Fn(usize) -> bool| (0..SIZE).filter(|&i| f(i)).collect::<Vec<_>>();
        json!({
            "players": self.players,
            "net": (0..self.players.len()).map(|p| self.net(p)).collect::<Vec<_>>(),
            "deeds": self.deeds,
            "rent": (0..SIZE).map(|t| self.rent(t)).collect::<Vec<_>>(),
            "turn": self.turn,
            "actor": self.actor(),
            "round": self.round,
            "maxRounds": self.max_rounds,
            "phase": self.phase,
            "dice": self.dice,
            "doubles": self.doubles,
            "again": self.again,
            "trade": self.trade,
            "tradesLeft": self.trades_left,
            "trading": self.trading,
            "cupLeaves": self.cup_leaves,
            "lastCup": self.last_cup,
            "value": (0..SIZE).map(|t| self.value(t)).collect::<Vec<_>>(),
            "boost": (0..SIZE).map(|t| self.boost(t)).collect::<Vec<_>>(),
            // Quanto a próxima Copa vai multiplicar o aluguel da sede.
            "cup": Self::cup(self.next_cup()),
            // Até que nível o jogador da vez pode erguer no terreno em que está.
            "cap": self.cap(self.turn, self.players[self.turn].pos),
            "can": {
                "host": list(&|t| self.phase == Phase::Host && self.can_host(self.turn, t)),
                "pick": list(&|t| matches!(self.phase, Phase::Pick { card } if self.can_pick(self.turn, card, t))),
                "blame": (0..self.players.len()).filter(|&o| self.phase == Phase::Blame && self.can_blame(self.turn, o)).collect::<Vec<_>>(),
                "trade": list(&|t| self.deal() == Some(t)),
                "ride": list(&|t| self.phase == Phase::Roll && self.players[self.turn].ticket && self.can_ride(self.turn, t)),
            },
            // Quem está a um imóvel de vencer: (motivo, casa que falta).
            "close": (0..self.players.len()).map(|p| self.goals(p).into_iter()
                .filter(|(_, m)| m.len() == 1 && !self.players[p].out)
                .map(|(why, m)| (why, m[0])).collect::<Vec<_>>()).collect::<Vec<_>>(),
        })
    }
}
