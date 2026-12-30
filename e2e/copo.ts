/** Seis à mesa: quem chacoalha o copo é visto pelos outros. Uso: `npm run e2e:copo`. */
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { serve } from '../server/index.ts';

const shots = process.env.SHOTS;
const srv = await serve(0);
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--use-angle=vulkan', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader'],
});
const problems: string[] = [];
const paths = new Map<Page, (number[] | null)[]>();
async function open(name: string, hash: string, viewport: { width: number; height: number }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  paths.set(page, []);
  page.on('pageerror', (e) => problems.push(String(e.stack)));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    const m = JSON.parse(String(payload));
    if (m.t === 'shake') paths.get(page)!.push(m.path);
  }));
  await page.goto(`http://localhost:${srv.port}/${hash}`);
  await page.waitForSelector('.front', { timeout: 60_000 });
  await page.fill('#nome', name);
  return page;
}

try {
  const ana = await open('Ana', '', { width: 1440, height: 810 });
  await ana.click('text=Criar sala');
  const code = (await ana.textContent('.invite strong'))!;
  const beto = await open('Beto', `#${code}`, { width: 390, height: 844 });
  await beto.click('text=Entrar na partida');
  await beto.waitForSelector('.seats');
  for (let left = 3; left >= 0; left--) {
    await ana.click('text=Pôr o computador');
    await ana.waitForFunction((n) => document.querySelectorAll('.seats li.empty').length === n, left);
  }
  if (shots) await Promise.all([ana.screenshot({ path: `${shots}/c-sala.png` }), beto.screenshot({ path: `${shots}/c-sala-cel.png` })]);
  await ana.click('text=Começar partida');
  await beto.waitForSelector('.person:nth-child(6)');
  await beto.waitForSelector('.tale');

  // Joga até a vez de um dos dois e segura o copo.
  const people = [ana, beto];
  let who: Page | undefined;
  for (const end = Date.now() + 90_000; !who && Date.now() < end; await ana.waitForTimeout(100)) {
    for (const p of people) {
      if (await p.locator('.tip:not([hidden])').count()) who = p;
      else {
        const no = p.locator('.play:not([hidden]) button:has-text("Agora não"), .play:not([hidden]) button:has-text("Não comprar")').first();
        if (await no.count()) await no.click({ timeout: 1000 }).catch(() => {});
      }
    }
  }
  assert.ok(who, 'a vez de alguém chegou');
  const other = people.find((p) => p !== who)!;
  await ana.waitForTimeout(800);
  const tip = (await who.locator('.tip').boundingBox())!;
  // No celular a dica fica abaixo dos cartões, longe do copo: sobe até o cursor avisar que dá para pegar.
  const x = tip.x + tip.width / 2;
  let y = tip.y - 14;
  for (; y > 0; y -= 12) {
    await who.mouse.move(x, y);
    if (await who.evaluate(() => [...document.querySelectorAll('canvas')].some((c) => c.style.cursor === 'grab'))) break;
  }
  assert.ok(y > 0, 'o copo está acima da dica');
  await who.mouse.down();
  await who.waitForSelector('.tip:has-text("Solte para jogar")');
  assert.equal(await who.locator('.bar button:visible, .play button:visible').count(), 0, 'com o copo na mão, os botões somem');
  for (let k = 0; k < 40; k++) {
    await who.mouse.move(x - 60 + Math.sin(k * 0.9) * 55, y - 90 + Math.cos(k * 0.7) * 30);
    await who.waitForTimeout(35);
    if (k === 25 && shots) await Promise.all([who.screenshot({ path: `${shots}/c-quem.png` }), other.screenshot({ path: `${shots}/c-outro.png` })]);
  }
  const seen = paths.get(other)!.length;
  const points = paths.get(other)!.flatMap((p) => p ?? []).length / 2;
  assert.ok(seen >= 5 && points >= 15, `o outro recebeu ${seen} avisos e ${points} pontos`);
  assert.equal(paths.get(who)!.length, 0, 'quem chacoalha não recebe o próprio copo');
  await who.mouse.up();
  await other.waitForFunction(() => /tirou|Tirou/.test(document.querySelector('.log')!.textContent!), undefined, { timeout: 10_000 });
  await other.waitForTimeout(3500);
  if (shots) await Promise.all([ana.screenshot({ path: `${shots}/c-mesa.png` }), beto.screenshot({ path: `${shots}/c-mesa-cel.png` })]);
  assert.deepEqual(problems, []);
  console.log(`ok: ${seen} avisos, ${points} pontos do copo`);
} finally {
  await browser.close();
  srv.close();
}
