import type { Tile } from '../../../shared/types.ts';
import { FEES, GROUP, money, PLAYER } from '../theme.ts';
import { icon as mark } from '../world/board.ts';
import { art, type Art } from './art.ts';
import { dialog, h } from './dom.ts';

/** Quadrinho com o mesmo desenho que a casa tem no tabuleiro. */
function tile(kind: Tile['kind'], floor: string, name = '') {
  const el = h('canvas', { class: 'swatch', width: 112, height: 112, 'aria-hidden': 'true' });
  const c = el.getContext('2d')!;
  c.fillStyle = floor;
  c.fillRect(0, 0, 112, 112);
  c.textAlign = 'center';
  c.translate(56, 56);
  c.scale(170, 170);
  mark(c, { kind, name } as Tile);
  return el;
}
/** Quadrinho com um dos desenhos dos cartões de ação. */
const drawn = (name: Art, floor: string) => h('span', { class: 'swatch', style: `background:${floor}` }, art(name));

/** Desenho feito só de formas fixas daqui. */
function sketch(body: string) {
  const el = h('span', { class: 'sketch' });
  el.innerHTML = `<svg viewBox="0 0 120 64" aria-hidden="true">${body}</svg>`;
  return el;
}
const bag = (x: number, c: string) => `<path d="M${x} 26h18l2 22h-22z" fill="${c}"/><path d="M${x + 4} 27v-3a5 5 0 0 1 10 0v3" fill="none" stroke="${c}" stroke-width="2.500"/>`;
const MALLS = sketch.bind(null, bag(9, '#b4603c') + bag(37, '#6f5a9e') + bag(65, '#2f7d58') + bag(93, '#2a3338'));
const SIDE = sketch.bind(null, '<path d="M60 6 108 32 60 58 12 32z" fill="none" stroke="#c9c2b4" stroke-width="6" stroke-linejoin="round"/><path d="M12 32 60 58" stroke="#d9a21b" stroke-width="9" stroke-linecap="round"/>');
const GROUPS = sketch.bind(null, [0, 4, 6].map((g, r) => [0, 1, 2].map((k) => `<rect x="${30 + k * 21}" y="${7 + r * 18}" width="18" height="14" rx="2" fill="${GROUP[g]}"/>`).join('')).join(''));

const line = (title: string, text: string) => h('li', null, h('b', null, title), h('p', null, text));
const place = (pic: Node, title: string, text: string) => h('li', null, pic, h('div', null, h('b', null, title), h('p', null, text)));
const goal = (pic: Node, title: string, text: string) => h('li', null, pic, h('b', null, title), h('p', null, text));

const TABS: [string, () => Node[]][] = [
  ['Sua vez', () => [
    h('ol', { class: 'steps' },
      h('li', null, art('dice'), h('b', null, 'Lance os dados'), h('p', null, 'Pelo botão, ou segure o copo, chacoalhe e solte.')),
      h('li', null, art('h1', PLAYER[0]), h('b', null, 'Resolva a casa'), h('p', null, 'Compre, construa, pague o aluguel ou siga o que ela pedir.')),
      h('li', null, art('walk'), h('b', null, 'A vez passa'), h('p', null, 'Sozinha, assim que não houver mais nada a decidir.'))),
    h('ul', { class: 'lines' },
      line('Dupla', 'Tirou dois números iguais, joga de novo. Três duplas seguidas levam ao Na Hora.'),
      line('Negociar', 'Só se o host permitir na sala. Ao cair no imóvel de alguém, proponha ao dono dinheiro ou uma troca por ele. Nesse caso, encerre o turno pelo botão.'),
      line('Ordem de jogada', 'Quem começa tem a primeira escolha dos terrenos. Para compensar, cada lugar seguinte recebe 5% a mais de dinheiro inicial.'),
      line('Dados automáticos', 'Com a chave ligada, o lançamento sai sozinho na sua vez.'),
      line('Som', 'O alto-falante no alto da tela abre o volume da música e dos efeitos.')),
    h('div', { class: 'clocks' },
      h('p', null, h('strong', null, 'Tempo da sala'), 'para lançar os dados'),
      h('p', null, h('strong', null, '20 s'), 'para decidir depois')),
    h('p', { class: 'fine' }, 'Se o tempo acabar, o jogo faz o mínimo por você: anda e paga, mas não compra. Tocar nos comandos devolve o tempo cheio.'),
  ]],
  ['Imóveis', () => [
    h('ol', { class: 'ladder' }, (['lot', 'h1', 'h2', 'h3', 'hotel'] as Art[]).map((a, k) =>
      h('li', null, art(a, PLAYER[0]), h('b', null, ['Terreno', '1 casa', '2 casas', '3 casas', 'Hotel'][k])))),
    h('p', { class: 'fine' }, 'Quanto mais construído, maior o aluguel.'),
    h('ul', { class: 'lines' },
      line('Comprar', 'Num terreno livre, leve só o terreno ou já com casas: até duas na primeira volta, até três depois.'),
      line('Construir', 'Ao voltar a um terreno seu, construa mais. Com três casas nele, dá para erguer o hotel.'),
      line('Disputar com o dono', 'Depois de pagar o aluguel, desafie o dono nos dados, em melhor de três: maior soma vence a rodada, e empate repete. Se ganhar, fica com o imóvel pelo dobro do valor; se perder, não paga nada. Hotéis e shoppings estão protegidos.'),
      line('Aluguel em dobro', 'Vale para quem tem o monopólio, o grupo de cor completo, e para os terrenos com bandeirinhas. O valor escrito na casa já é o total.'),
      line('Vizinhos iguais', 'Terrenos seus, lado a lado e no mesmo nível, se juntam e evoluem como um lugar só. É só o visual: o aluguel não muda.'),
      line('Shoppings', 'O aluguel dobra a cada shopping do mesmo dono, e os prédios dele crescem juntos. Com os quatro, ele vence.')),
  ]],
  ['Casas', () => [
    h('ul', { class: 'places' },
      place(drawn('cash', '#dcc07a'), 'Partida', `A cada passagem por ela, o Banco Central paga ${money(FEES.salary)}.`),
      place(tile('luck', '#fffaf0'), 'Sorte ou Azar', 'Tire uma carta do monte. Metade ajuda: prêmio, viagem, desconto no aluguel ou um golpe nos adversários, como terremoto, incêndio e apagão, em que você escolhe o alvo no tabuleiro. Metade atrapalha. Terremoto derruba as casas e o terreno volta à venda; só hotel resiste.'),
      place(tile('tax', '#d3dde0'), 'IPTU', 'O imposto leva 10% do seu patrimônio.'),
      place(drawn('pass', '#c5d0d3'), 'Na Hora', `Você fica na fila. Saia com uma dupla, com um agendamento ou pagando ${money(FEES.bail)}. Na terceira tentativa a senha é chamada.`),
      place(drawn('cup', '#a9bb8c'), 'Copa do Mundo', `Por ${money(FEES.host)}, toque num imóvel seu para ser a sede. Só existe uma: a anterior deixa de valer. A 1ª Copa multiplica o aluguel por 2, a 2ª por 3, e assim por diante, até 6. A taça mostra quanto. Se o dono vender a sede, a Copa sai do terreno e a próxima continua a contagem; o host pode mudar isso no lobby.`),
      place(drawn('bus', '#b3c5d1'), 'Rodoviária Interestadual', `A jogada termina aqui, mesmo com dupla. Na sua próxima vez, escolha: lançar os dados ou, por ${money(FEES.ride)}, embarcar para um imóvel livre ou seu.`),
      place(tile('mall', '#ddd6e2', 'ParkShopping'), 'Shopping', 'São quatro. Quem juntar todos vence.')),
  ]],
  ['Vitória', () => [
    h('h3', null, 'Vence na hora quem tiver'),
    h('ul', { class: 'goals' },
      goal(MALLS(), 'Os quatro shoppings', 'Um em cada lado do tabuleiro.'),
      goal(SIDE(), 'Um lado inteiro', 'Todos os terrenos de um dos quatro lados.'),
      goal(GROUPS(), 'Três grupos de cor', 'Os três completos ao mesmo tempo.')),
    h('p', { class: 'fine' }, 'O cartão de cada jogador avisa quando falta um só imóvel para vencer.'),
    h('ul', { class: 'lines' },
      line('Último de pé', 'Se todos os outros falirem, a partida é sua.'),
      line('Fim das rodadas', 'Ganha o maior patrimônio: dinheiro, terrenos e construções.'),
      line('Fim da partida', 'Todos voltam ao lobby da mesma sala. Lá dá para chamar mais gente, trocar o peão ou as opções e começar outra.'),
      line('Sem dinheiro', 'Toque no tabuleiro nos imóveis que quer vender ao banco, pela metade do valor, e confirme quando a soma cobrir a dívida. Se não bastar, você faliu: tudo é vendido, o credor recebe o que der e fica no prejuízo do resto.')),
  ]],
  ...(__NET__ === 'none' ? [] : [['Online', () => [
    h('ol', { class: 'steps' },
      h('li', null, h('b', null, 'Crie a sala'), h('p', null, 'Ela ganha um código de quatro letras.')),
      h('li', null, h('b', null, 'Mande o link'), h('p', null, 'Quem abrir põe o nome, escolhe o peão e entra.')),
      h('li', null, h('b', null, 'Comece'), h('p', null, 'De 2 a 6 jogadores. O computador completa os lugares, e quem chegar depois assiste, com o nome à vista de todos.'))),
    h('ul', { class: 'lines' },
      line('Se você cair', 'Abra o link de novo no mesmo navegador: seu lugar fica guardado.'),
      ...(__NET__ === 'peer' ? [
        line('Quem é o host', 'Quem cria a sala. A partida roda no navegador dele, então a página precisa ficar aberta.'),
        line('Se o host sair', 'Assume quem entrou primeiro depois dele, e o jogo continua de onde estava.'),
      ] : [])),
  ]] as [string, () => Node[]]]),
];

export function showRules() {
  const body = h('div', { class: 'page', role: 'tabpanel', id: 'regra', tabindex: 0 });
  const tabs = TABS.map(([name], k) => h('button', { type: 'button', role: 'tab', 'aria-controls': 'regra', onclick: () => open(k) }, name));
  const open = (k: number, focus = false) => {
    tabs.forEach((t, i) => {
      t.setAttribute('aria-selected', String(i === k));
      t.tabIndex = i === k ? 0 : -1;
    });
    body.setAttribute('aria-label', TABS[k][0]);
    body.replaceChildren(...TABS[k][1]());
    body.scrollTop = 0;
    if (focus) tabs[k].focus();
  };
  const bar = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Assuntos', onkeydown: (e: KeyboardEvent) => {
    const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    open((tabs.indexOf(e.target as HTMLButtonElement) + dir + tabs.length) % tabs.length, true);
  } }, tabs);
  open(0);
  dialog('Como jogar', bar, body, h('p', { class: 'version' }, __VERSION__)).classList.add('guide');
}
