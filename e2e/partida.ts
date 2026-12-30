/** Partida real em cinco navegadores: quatro jogadores e um espectador. Uso: `npm run e2e`. */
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

async function open(hash = '', viewport = { width: 1000, height: 640 }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.on('pageerror', (e) => problems.push(String(e.stack)));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto(`http://localhost:${srv.port}/${hash}`);
  await page.waitForSelector('.front', { timeout: 60_000 });
  return page;
}
const logOf = (p: Page) => p.locator('.log li').allTextContents();

try {
  const host = await open();
  await host.fill('#nome', 'Ana');
  await host.click('text=Criar sala');
  const code = (await host.textContent('.invite strong'))!;
  assert.match(code, /^[A-Z]{4}$/);

  const players = [host];
  for (const name of ['Beto', '<img src=x>', 'Duda']) {
    const p = await open(`#${code}`);
    await p.fill('#nome', name);
    await p.click('button:has-text("Entrar")');
    await p.waitForSelector('.seats');
    players.push(p);
    // O último a chegar troca de peão; os já escolhidos ficam travados.
    if (name === 'Duda') {
      assert.equal(await p.locator('.pawn:disabled').count(), 3);
      await p.click('.pawn:has-text("Peba")');
      await host.waitForSelector('.seats :text("Peba")');
    }
  }
  const crowd = await open(`#${code}`, { width: 390, height: 780 });
  await crowd.fill('#nome', 'Eva');
  await crowd.click('button:has-text("Assistir")');
  await crowd.waitForSelector('text=Você está na plateia');
  if (shots) await host.screenshot({ path: `${shots}/e-lobby.png` });

  await host.click('text=Começar partida');
  await crowd.waitForSelector('.hud');
  await crowd.waitForSelector('.person');
  assert.equal(await crowd.locator('.person b img').count(), 0, 'nome não vira HTML');

  let turns = 0;
  const end = Date.now() + 120_000;
  while (turns < 9 && Date.now() < end) {
    for (const p of players) {
      const main = p.locator('.play:not([hidden]) button.main:not(:disabled), .play:not([hidden]) button:has-text("Agora não"), .bar:not(.quiet) button.main:not(:disabled)').first();
      if (!(await main.count())) continue;
      const label = (await main.textContent())!;
      await main.click({ timeout: 2000 }).catch(() => {});
      if (label.startsWith('Lançar')) turns++;
    }
    await host.waitForTimeout(150);
  }
  assert.ok(turns >= 9, `só ${turns} turnos jogados`);

  // Cai no meio da partida e volta para o mesmo lugar.
  await players[2].reload();
  await players[2].waitForSelector('.hud');
  await players[2].waitForSelector('.person:nth-child(3) .tag-line:text-matches("você|Sua vez")');

  await host.waitForTimeout(6000);
  if (shots) {
    await crowd.screenshot({ path: `${shots}/e-crowd.png` });
    await host.screenshot({ path: `${shots}/e-host.png` });
  }
  assert.deepEqual(await logOf(crowd), await logOf(host), 'espectador vê a mesma história');
  const cash = (p: Page) => p.locator('.person strong').allTextContents();
  assert.deepEqual(await cash(crowd), await cash(host));
  assert.equal(await crowd.locator('.bar button').count(), 0, 'espectador não tem botões de jogada');
  assert.deepEqual(problems, []);
  console.log(`ok: ${turns} turnos, ${(await logOf(host)).length} lances iguais para jogadores e plateia`);
} finally {
  await browser.close();
  srv.close();
}
