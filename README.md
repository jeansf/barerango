# Barerangô

**Jogar: https://jeansf.github.io/barerango/**

Jogo de tabuleiro de negócios para 2 a 6 jogadores, com plateia ao vivo. Edição Brasília: do Paranoá Park ao Lago Sul. O tabuleiro fica na mesa de centro da sala de uma casa, em 3D, visto em perspectiva isométrica.

As regras completas estão no botão **?** dentro do jogo.

## Na internet, sem servidor

`npm run build:pages` gera `dist-pages/index.html`: um arquivo só, que funciona em qualquer hospedagem de páginas, como o GitHub Pages.

`npm run publicar` gera esse arquivo e o envia, junto com o código, para este repositório: o código fica em `main` e a página em `gh-pages`, de onde o GitHub Pages a serve.

Nessa versão a partida roda no navegador de quem cria a sala, o **host**, e os outros se ligam direto a ele por WebRTC (`client/src/mesh.ts`). O serviço público do [PeerJS](https://peerjs.com) apresenta um navegador ao outro, e os servidores STUN do Google e da Cloudflare ajudam a achar o caminho; os lances não passam por eles. Se o host sai ou cai, assume quem entrou primeiro depois dele, do último estado que recebeu, com o baralho embaralhado de novo.

Dois limites: em algumas redes fechadas a ligação direta não acontece, porque não há servidor de repasse (TURN); e o host, por rodar a partida, conseguiria trapacear.

## Rodar com servidor

Precisa do Node 22.18 ou mais novo.

```sh
npm install
npm run build
npm start          # http://localhost:8080 (PORT=8090 npm start para trocar a porta)
```

Crie uma sala e mande o link. Quem abre escolhe **Entrar** ou **Assistir**. Na mesma rede, use o IP da máquina no lugar de `localhost`. Para testar sozinho, abra várias abas: cada uma é um jogador.

Por padrão o servidor atende em todas as interfaces. `HOST=192.168.0.10 npm start` limita a uma só.

Atrás de um proxy (nginx, Cloudflare), libere WebSocket em `/ws`.

## Como é feito

| Pasta | O que tem |
| --- | --- |
| `engine/` | Regras, jogador automático e física dos dados, em Rust compilado para WebAssembly |
| `shared/` | `engine.wasm` pronto, a sala (`room.ts`) e os tipos usados pelos dois lados |
| `server/` | HTTP e WebSocket |
| `client/` | Cena 3D (Three.js) e interface |
| `e2e/` | Partidas reais em vários navegadores, com e sem servidor |

O servidor roda o WebAssembly e decide tudo; o navegador só pede jogadas e mostra o resultado. O baralho e o gerador de sorteios nunca saem do servidor. O treino contra o computador e a versão sem servidor rodam a mesma sala (`shared/room.ts`) dentro do navegador.

Salas ficam na memória: reiniciar o servidor encerra as partidas.

## Versão

O número vem de `package.json` (`npm version patch --no-git-tag-version` para subir). A tela de entrada e a janela **Como jogar** mostram a versão, o código da build e a data. O código sai do conteúdo de `client/` e `shared/`: dois endereços com o mesmo código estão com o mesmo jogo.

## Mudar o jogo

- Casas, preços, aluguéis e cartas: `engine/src/board.rs`
- Regras: `engine/src/game.rs`
- Cores, bairros e nomes dos peões: `client/src/theme.ts`; modelos em `client/src/world/pieces.ts`
- Chão que evolui com as construções: `client/src/world/terrain.ts`; as construções: `houses.ts`; bandeirolas da festa: `party.ts`
- Mapa de Brasília no centro: `client/src/world/board.ts`; monumentos e casas especiais: `landmarks.ts`; moldura de madeira: `frame.ts`
- Interface: `client/src/ui/`; as cores e a moldura das janelas estão no começo de `client/src/style.css`

A abertura (`client/src/grito.mp3`) é composição própria: narrador do modelo Kokoro-82M (Apache 2.0) e orquestra do banco FluidR3 GM (MIT). Os tempos do letreiro (`.tale`, em `client/src/style.css`) seguem esse áudio. A música de fundo (`client/src/musica.mp3`) também é composição própria, com o mesmo banco de instrumentos.

Depois de mexer em `engine/`, rode `npm run engine` para gerar o `engine.wasm`. Isso precisa do Rust com o alvo `wasm32-unknown-unknown`; se houver um instalado em `.toolchain/`, fora do git, os scripts usam esse.

```sh
npm run dev        # recarrega sozinho, em http://localhost:5173
npm test           # regras e servidor
npm run e2e:pages  # salas sem servidor: convite, troca de host e volta (REAL=1 usa o PeerJS de verdade)
npm run e2e:fim    # fim de partida: voltar ao lobby, entrar mais gente, começar outra
npm run e2e:copo   # seis à mesa: o copo de quem joga aparece para os outros
npm run e2e:disputa # disputa nos dados, venda no tabuleiro, carta e plateia
npm run e2e        # cinco navegadores (CHROME=/caminho/do/chrome se o Playwright não tiver o dele)
```
