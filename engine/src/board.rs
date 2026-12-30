//! O tabuleiro: 32 casas, 9 por lado contando os cantos (0, 8, 16 e 24).

use serde::{Deserialize, Serialize};

pub const SIZE: usize = 32;
pub const JAIL: usize = 8;
/// Nível 1 a 3: casas; 4: hotel.
pub const HOTEL: u8 = 4;
pub const BAIL: i32 = 200;
pub const SALARY: i32 = 250;
/// Dinheiro a mais no início para cada lugar depois do primeiro a jogar, em % do valor inicial.
pub const HEADSTART: i32 = 5;
pub const FARE: i32 = 100;
pub const HOSTING: i32 = 100;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Start,
    Lot,
    Mall,
    Luck,
    /// 10% do patrimônio.
    Tax,
    Jail,
    Cup,
    /// Rodoviária: viagem na jogada seguinte.
    Station,
}

#[derive(Clone, Copy, Serialize, Debug)]
pub struct Tile {
    pub kind: Kind,
    pub name: &'static str,
    pub sub: &'static str,
    /// Grupo de cor (0 a 7); -1 fora dos terrenos.
    pub group: i8,
    pub price: i32,
    /// Custo de cada construção.
    pub build: i32,
    /// Terreno, 1 a 3 casas e hotel. Nos shoppings, com 1 a 4 do mesmo dono.
    pub rent: [i32; 5],
}

const fn round5(v: i32) -> i32 {
    (v + 2) / 5 * 5
}

/// Rendimento relativo de cada grupo, em %: como nos jogos do gênero, o bairro caro rende mais por real investido.
const YIELD: [i32; 8] = [92, 92, 95, 100, 105, 110, 116, 125];

const fn lot(name: &'static str, sub: &'static str, group: i8, price: i32, build: i32) -> Tile {
    let base = price * YIELD[group as usize];
    Tile {
        kind: Kind::Lot,
        name,
        sub,
        group,
        price,
        build,
        rent: [
            round5(base * 12 / 10_000),
            round5(base * 45 / 10_000),
            round5(base * 95 / 10_000),
            round5(base * 165 / 10_000),
            round5(base * 270 / 10_000),
        ],
    }
}

/// Aluguel com 1, 2, 3 ou 4 shoppings: dobra a cada um.
const fn mall(name: &'static str, price: i32) -> Tile {
    let r = round5(price * 22 / 100);
    Tile { kind: Kind::Mall, name, sub: "Shopping", group: -1, price, build: 0, rent: [r, r * 2, r * 4, r * 8, 0] }
}

const fn special(kind: Kind, name: &'static str, sub: &'static str) -> Tile {
    Tile { kind, name, sub, group: -1, price: 0, build: 0, rent: [0; 5] }
}

const LUCK: Tile = special(Kind::Luck, "Sorte ou Azar", "Retire uma carta");

/// Os preços sobem devagar no começo e depressa no fim: a primeira perna é barata e rende pouco,
/// a última decide a partida. Cada grupo junta bairros vizinhos, e cada shopping fica ao lado de onde existe.
pub static BOARD: [Tile; SIZE] = [
    special(Kind::Start, "Partida", "Receba o salário ao passar"),
    lot("Paranoá Park", "Barragem do Paranoá", 0, 50, 30),
    LUCK,
    lot("Sobradinho", "Polo de Cinema", 0, 70, 30),
    mall("Recanto Shopping", 140),
    lot("Recanto das Emas", "Terra das emas", 1, 90, 50),
    lot("Riacho Fundo II", "Parque do Riacho", 1, 100, 50),
    lot("Samambaia", "Três Meninas", 1, 120, 50),
    special(Kind::Jail, "Na Hora", "Pegue a senha e espere"),
    lot("Ponte Alta", "Vizinha do Gama", 2, 140, 80),
    lot("Gama", "Bezerrão", 2, 160, 80),
    LUCK,
    mall("Taguatinga Shopping", 180),
    lot("Ceilândia", "Casa do Cantador", 3, 180, 100),
    lot("Taguatinga", "Praça do Relógio", 3, 200, 100),
    lot("Águas Claras", "Parque", 3, 220, 100),
    special(Kind::Cup, "Copa do Mundo", "Mané Garrincha"),
    lot("Guará", "Feira do Guará", 4, 250, 140),
    lot("Park Sul", "Vizinho do ParkShopping", 4, 270, 140),
    lot("Sudoeste", "Parque da Cidade", 4, 290, 140),
    mall("ParkShopping", 240),
    lot("Asa Sul", "Igrejinha", 5, 320, 170),
    lot("Asa Norte", "UnB", 5, 340, 170),
    lot("Noroeste", "Setor ecológico", 5, 360, 170),
    special(Kind::Station, "Rodoviária", "Interestadual de Brasília"),
    lot("Park Way", "Mansões", 6, 400, 210),
    lot("Jardim Botânico", "Condomínios", 6, 440, 210),
    LUCK,
    mall("Iguatemi", 320),
    lot("Lago Norte", "Península Norte", 7, 500, 250),
    special(Kind::Tax, "IPTU", "10% do patrimônio"),
    lot("Lago Sul", "Pontão", 7, 600, 250),
];

pub fn ownable(t: usize) -> bool {
    matches!(BOARD[t].kind, Kind::Lot | Kind::Mall)
}

/// Terrenos do mesmo grupo; para shoppings, todos os shoppings.
pub fn siblings(t: usize) -> impl Iterator<Item = usize> {
    let me = BOARD[t];
    (0..SIZE).filter(move |&i| BOARD[i].kind == me.kind && BOARD[i].group == me.group)
}

/// Terrenos de um lado do tabuleiro. Shoppings não entram na conta.
pub fn side(s: usize) -> impl Iterator<Item = usize> {
    (s * 8 + 1..s * 8 + 8).filter(|&i| BOARD[i].kind == Kind::Lot)
}

/// Carta em que o jogador escolhe o alvo no tabuleiro.
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Pick {
    /// Destrói um terreno adversário sem hotel: as casas somem e ele volta a ser de ninguém.
    Quake,
    /// Queima um nível de construção de um adversário.
    Fire,
    /// Um imóvel adversário fica sem cobrar aluguel por `DARK` rodadas.
    Dark,
    /// Uma casa de graça num terreno próprio.
    House,
    /// Um terreno próprio entra em festa.
    Party,
}

#[derive(Clone, Copy, Debug)]
pub enum Effect {
    /// Recebe do banco (positivo) ou paga ao banco (negativo).
    Cash(i32),
    /// Recebe até este valor de cada adversário.
    FromEach(i32),
    /// Paga este valor a cada adversário.
    ToEach(i32),
    /// Quem tem mais dinheiro dá até este valor a quem tem menos.
    Robin(i32),
    /// Vai até a casa, recebendo o salário se passar pela Partida.
    GoTo(usize),
    NextMall,
    Back(usize),
    Jail,
    Pass,
    /// Paga por casa e por hotel.
    Repairs(i32, i32),
    /// Quanto por cento do próximo aluguel vai pagar.
    Share(i32),
    Choose(Pick),
    /// Manda um adversário para o Na Hora.
    Blame,
    /// Par ou ímpar nos dados, valendo `STAKE`.
    Bet,
    /// Terremoto num terreno sorteado entre todos os que têm dono, menos os de hotel.
    Quake,
    /// Fogo na construção mais valiosa de quem tirou a carta.
    Fire,
    /// O imóvel que mais rende de quem tirou a carta fica sem luz.
    Dark,
    /// O governo compra, pelo preço de tabela, o terreno vazio mais barato de quem tirou a carta.
    Expropriate,
}

/// Rodadas sem luz, contando a atual.
pub const DARK: u32 = 3;
/// Aposta no par ou ímpar.
pub const STAKE: i32 = 150;

/// Metade sorte (as primeiras), metade azar.
pub const GOOD: usize = 20;
pub static CARDS: [(&str, Effect); 40] = [
    ("Sua nomeação no concurso saiu no Diário Oficial.", Effect::Cash(200)),
    ("Aquele precatório finalmente foi pago.", Effect::Cash(150)),
    ("Sua barraca na Feira da Torre vendeu tudo.", Effect::Cash(80)),
    ("A restituição do imposto caiu na conta.", Effect::Cash(100)),
    ("Churrasco na beira do lago: receba R$ 25 de cada adversário pela vaquinha.", Effect::FromEach(25)),
    ("Convite para jantar no Lago Sul. Vá até lá.", Effect::GoTo(31)),
    ("Você ganhou ingresso para o Mané Garrincha. Vá para a Copa do Mundo.", Effect::GoTo(16)),
    ("Passagem em promoção! Vá para a Rodoviária Interestadual.", Effect::GoTo(24)),
    ("Volte para a Partida e receba o salário.", Effect::GoTo(0)),
    ("Dia de liquidação: vá até o próximo shopping.", Effect::NextMall),
    ("Você conseguiu agendamento pelo site. Guarde para sair do Na Hora.", Effect::Pass),
    ("Cupom de desconto! Seu próximo aluguel sai pela metade.", Effect::Share(50)),
    ("Você conhece o dono! Seu próximo aluguel sai de graça.", Effect::Share(0)),
    ("Terremoto! Escolha um terreno adversário para vir abaixo. Só hotel resiste.", Effect::Choose(Pick::Quake)),
    ("Incêndio! Escolha uma construção adversária para perder um andar.", Effect::Choose(Pick::Fire)),
    ("Apagão! Escolha um imóvel adversário para ficar 3 rodadas sem cobrar aluguel.", Effect::Choose(Pick::Dark)),
    ("Mutirão da vizinhança: erga uma casa de graça num terreno seu.", Effect::Choose(Pick::House)),
    ("O arraiá vai ser na sua quadra! Escolha um terreno seu para entrar em festa.", Effect::Choose(Pick::Party)),
    ("Denúncia anônima: mande um adversário para a fila do Na Hora.", Effect::Blame),
    ("Bolão da firma: aposte R$ 150 no par ou ímpar. Acertou, dobrou!", Effect::Bet),
    ("Agosto chegou, umidade em 10%. Compre três umidificadores.", Effect::Cash(-60)),
    ("Choveu e a tesourinha alagou com seu carro dentro.", Effect::Cash(-150)),
    ("Você errou a tesourinha e deu a volta na cidade. Pague a gasolina.", Effect::Cash(-70)),
    ("Festa junina da quadra por sua conta.", Effect::Cash(-100)),
    ("Uma jaca caiu no capô do seu carro. Pague a funilaria.", Effect::Cash(-120)),
    ("Obra sem alvará: R$ 40 por casa e R$ 150 por hotel.", Effect::Repairs(40, 150)),
    ("Você caiu no golpe do Pix.", Effect::Cash(-200)),
    ("Seu carro foi parar no pátio do Detran.", Effect::Cash(-130)),
    ("O cano estourou e alagou o vizinho de baixo.", Effect::Cash(-110)),
    ("O som passou das dez. Pague a multa da Lei do Silêncio.", Effect::Cash(-80)),
    ("Domingo, e o Eixão está fechado para carros. Volte 2 casas.", Effect::Back(2)),
    ("Você perdeu a entrada da quadra. Volte 3 casas.", Effect::Back(3)),
    ("Faltou um documento autenticado. Vá para o Na Hora.", Effect::Jail),
    ("Tremeu tudo! Um terreno sorteado, de qualquer jogador, vem abaixo. Só hotel resiste.", Effect::Quake),
    ("Queimada no Cerrado: sua construção mais valiosa perde um andar.", Effect::Fire),
    ("Caiu a luz! Seu imóvel que mais rende fica 3 rodadas sem cobrar aluguel.", Effect::Dark),
    ("O próximo dono de imóvel achou você com cara de turista: aluguel 50% mais caro.", Effect::Share(150)),
    ("Você perdeu a aposta e paga o pastel: R$ 25 para cada adversário.", Effect::ToEach(25)),
    ("Imposto das grandes fortunas: quem tem mais dinheiro dá R$ 150 a quem tem menos.", Effect::Robin(150)),
    ("Desapropriação para a obra do metrô: o governo compra seu terreno vazio mais barato.", Effect::Expropriate),
];
