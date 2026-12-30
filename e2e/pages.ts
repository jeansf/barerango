/**
 * Salas sem servidor, na versão do github.io: convite pelo link, troca de host e volta de quem caiu.
 * O serviço que apresenta os navegadores é imitado aqui; com `REAL=1`, usa o de verdade. Uso: `npm run e2e:pages`.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page, type WebSocketRoute } from 'playwright';

const html = await readFile(join(import.meta.dirname, '../dist-pages/index.html'));
const http = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)).listen(0);
const URL0 = process.env.SITE ?? `http://localhost:${(http.address() as AddressInfo).port}/barerango/`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--use-angle=vulkan', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader'],
});
const problems: string[] = [];

/** O mesmo que o PeerServer faz: um endereço por conexão e recados de um para outro. */
const book = new Map<string, WebSocketRoute>();
/** Atraso dos recados entre duas páginas; infinito é não entregar. */
let lag = (_from: Page, _to: Page) => 0;
const owner = new Map<WebSocketRoute, Page>();
/** Página congelada: os recados esperam por ela, como no serviço de verdade. */
let frozen: Page | null = null;
let waiting: (() => void)[] = [];
function broker(page: Page, ws: WebSocketRoute) {
  const id = new URL(ws.url()).searchParams.get('id')!;
  if (book.has(id)) {
    ws.send(JSON.stringify({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } }));
    return void ws.close();
  }
  book.set(id, ws);
  owner.set(ws, page);
  ws.send(JSON.stringify({ type: 'OPEN' }));
  const gone = () => void (book.get(id) === ws && book.delete(id));
  ws.onClose(gone);
  page.once('close', gone);
  page.once('domcontentloaded', gone);
  ws.onMessage((raw) => {
    const m = JSON.parse(String(raw));
    if (m.type === 'HEARTBEAT') return;
    if (process.env.LOG && m.type !== 'CANDIDATE') console.log(`${(performance.now() / 1000).toFixed(1)} ${id.slice(0, 16)} -> ${String(m.dst).slice(0, 16)} ${m.type}`);
    const to = book.get(m.dst);
    if (to) {
      const ms = lag(page, owner.get(to)!);
      const give = () => book.get(m.dst)?.send(JSON.stringify({ ...m, src: id }));
      if (frozen && owner.get(to) === frozen) waiting.push(give);
      else if (!ms) give();
      else if (ms < Infinity) setTimeout(give, ms);
    }
    else if (m.type !== 'LEAVE') setTimeout(() => book.get(id) === ws && ws.send(JSON.stringify({ type: 'EXPIRE', src: m.dst, dst: id })), 1000);
  });
}

async function open(ctx: BrowserContext, hash = '') {
  const page = await ctx.newPage();
  if (!process.env.REAL) await page.routeWebSocket(/peerjs/, (ws) => broker(page, ws));
  page.on('pageerror', (e) => {
    // O PeerJS reclama quando o canal chega a uma ligação que já fechamos. Não há quem o ouviria.
    if (!e.message.includes("reading '_initializeDataChannel'")) problems.push(String(e.stack));
  });
  await page.goto(URL0 + hash);
  await page.waitForSelector('.front', { timeout: 60_000 });
  return page;
}
const person = () => browser.newContext({ viewport: { width: 1000, height: 640 } });
const hosted = (p: Page) => p.evaluate(() => JSON.parse(sessionStorage.getItem('mesa') ?? '{}').hosting === true);
const seen = (p: Page) => p.evaluate(() => {
  const m = JSON.parse(sessionStorage.getItem('mesa')!);
  return { epoch: m.crew.epoch as number, line: m.crew.line.length as number, players: m.state?.players, deeds: m.state?.deeds, round: m.state?.round };
});
async function until(what: string, ok: () => Promise<boolean>, ms = 40_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await ok().catch(() => false)) return console.log(`ok   ${what} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    await new Promise((r) => setTimeout(r, 150));
  }
  for (const c of browser.contexts()) for (const p of c.pages()) console.log(await p.evaluate(() => [sessionStorage.getItem('mesa')?.replace(/"state":.*?,"hosting/, '"hosting'), document.querySelector('.offline')?.textContent, document.querySelector('.toasts')?.textContent, document.querySelector('#ui')?.firstElementChild?.className].join(' | ')).catch(String));
  throw new Error(`não aconteceu: ${what}`);
}
async function play(people: Page[], turns: number) {
  const end = Date.now() + 90_000;
  for (let n = 0; n < turns && Date.now() < end; ) {
    for (const p of people) {
      const main = p.locator('.play:not([hidden]) button.main:not(:disabled), .play:not([hidden]) button:has-text("Agora não"), .bar:not(.quiet) button.main:not(:disabled)').first();
      if (!(await main.count())) continue;
      const label = await main.textContent();
      await main.click({ timeout: 2000 }).catch(() => {});
      if (label?.startsWith('Lançar')) n++;
    }
    await people[0].waitForTimeout(150);
  }
}

try {
  const [ca, cb, cc, ce] = await Promise.all([person(), person(), person(), person()]);
  const ana = await open(ca);
  await ana.fill('#nome', 'Ana');
  await ana.click('text=Criar sala');
  await ana.waitForSelector('.invite strong', { timeout: 30_000 });
  const code = (await ana.textContent('.invite strong'))!;
  assert.match(code, /^[A-Z]{4}$/);

  // Pelo link: vê quem está, põe o nome, escolhe um peão livre e entra.
  const enter = async (ctx: BrowserContext, name: string, pawn: string) => {
    const p = await open(ctx, `#${code}`);
    await p.waitForSelector('text=por você.', { timeout: 30_000 });
    assert.ok(await p.locator('.pawn:has-text("Brasília amarela")').isDisabled(), 'peão da Ana aparece ocupado');
    await p.fill('#nome', name);
    await p.click(`.pawn:has-text("${pawn}")`);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/g-convite.png` });
    await p.click('text=Entrar na partida');
    await p.waitForSelector('.seats', { timeout: 30_000 });
    await ana.waitForSelector(`.seats li:has-text("${name}"):has-text("${pawn}")`);
    return p;
  };
  const beto = await enter(cb, 'Beto', 'Capivara');
  const caio = await enter(cc, '<img src=x>', 'Ema');
  const eva = await open(ce, `#${code}`);
  await eva.fill('#nome', 'Eva');
  await eva.click('text=Só assistir');
  await eva.waitForSelector('text=Você está na plateia', { timeout: 30_000 });
  console.log('ok   convite pelo link, peão na entrada e plateia');

  await ana.click('text=Começar partida');
  await Promise.all([beto, caio, eva].map((p) => p.waitForSelector('.hud')));
  assert.equal(await eva.locator('.person b img').count(), 0, 'nome não vira HTML');
  await play([ana, beto, caio], 5);
  const calm = async (p: Page) => { let a = ''; for (;;) { const b = JSON.stringify(await seen(p)); if (a === b) return JSON.parse(b); a = b; await p.waitForTimeout(700); } };
  const before = await calm(eva);

  // O host fecha a página: assume o Beto, o primeiro que entrou, com a mesma partida.
  await ana.close();
  await until('Beto virou host quando a Ana fechou a página', () => hosted(beto));
  await until('Caio e Eva acharam o novo host', async () => (await seen(eva)).epoch === 2 && (await seen(caio)).epoch === 2);
  const after = await seen(eva);
  assert.equal(after.round, before.round);
  assert.deepEqual(after.deeds.map((d: { owner: number }) => d.owner), before.deeds.map((d: { owner: number }) => d.owner));
  assert.ok(!(await hosted(caio)) && !(await hosted(eva)));
  await play([beto, caio], 2);
  console.log('ok   a partida segue depois da troca');

  // Ana volta ao próprio lugar, agora como convidada.
  const ana2 = await open(ca, `#${code}`);
  await ana2.click('text=Voltar à sala');
  await ana2.waitForSelector('.person:nth-child(1) .tag-line:text-matches("você|Sua vez")', { timeout: 30_000 });
  await until('Ana voltou ao lugar dela', async () => (await seen(beto)).line === 4);
  assert.ok(!(await hosted(ana2)));

  // Beto sai de vez: agora é o Caio, porque a Ana entrou de novo por último.
  await beto.click('[aria-label="Sair da partida"]');
  await beto.click('dialog >> text="Sair"');
  await beto.waitForSelector('.front');
  await until('Caio virou host quando o Beto saiu', () => hosted(caio));
  await until('Ana e Eva seguiram o Caio', async () => (await seen(ana2)).epoch === 3 && (await seen(eva)).epoch === 3);
  await ana2.waitForSelector('.person:nth-child(2) small:has-text("computador")');

  // Celular bloqueado: o host congela, alguém assume, e ao acordar ele volta como convidado.
  const cdp = await cc.newCDPSession(caio);
  await cdp.send('Debugger.enable');
  await cdp.send('Debugger.pause');
  frozen = caio;
  // Pior caso: a Eva não enxerga a Ana e cai de volta no host antigo, que acorda sem saber da troca.
  const pair = (a: Page, b: Page, x: Page, y: Page) => (a === x && b === y) || (a === y && b === x);
  lag = (a, b) => (pair(a, b, ana2, eva) ? Infinity : pair(a, b, caio, ana2) ? 800 : 0);
  await until('Ana assumiu com o host congelado', () => hosted(ana2), 60_000);
  if (!process.env.REAL) await ana2.waitForTimeout(1500);
  await cdp.send('Debugger.resume');
  await cdp.send('Debugger.disable');
  frozen = null;
  for (const give of waiting.splice(0)) give();
  await until('o host antigo acordou e voltou como convidado', async () => !(await hosted(caio)) && (await seen(caio)).epoch >= 4, 60_000);
  await ana2.waitForTimeout(1500);
  lag = () => 0;
  await play([ana2, caio], 2);
  const hosts = () => Promise.all([ana2, caio, eva].map(hosted));
  console.log('     hosts (Ana, Caio, Eva):', (await hosts()).join(', '), 'trocas:', (await Promise.all([ana2, caio, eva].map(seen))).map((s) => s.epoch).join(', '));
  await until('a sala tem um host só', async () => (await hosts()).filter(Boolean).length === 1 && new Set((await Promise.all([ana2, caio, eva].map(seen))).map((s) => s.epoch)).size === 1, 60_000);

  // Recarregar a página volta sozinho para o lugar.
  await ana2.reload();
  await ana2.waitForSelector('.person:nth-child(1) .tag-line:text-matches("você|Sua vez")', { timeout: 40_000 });
  console.log('ok   recarregar volta ao lugar');
  assert.deepEqual(problems, []);
  console.log('ok');
} finally {
  await browser.close();
  http.close();
}
