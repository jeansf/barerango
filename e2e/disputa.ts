/** Disputa de imóvel nos dados e venda pelo tabuleiro, numa partida de verdade com plateia. Uso: `npm run e2e:disputa`. */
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
async function open(name: string, hash = '', viewport = { width: 1440, height: 810 }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.on('pageerror', (e) => problems.push(String(e.stack)));
  await page.goto(`http://localhost:${srv.port}/${hash}`);
  await page.waitForSelector('.front', { timeout: 60_000 });
  await page.fill('#nome', name);
  return page;
}
const shot = (p: Page, name: string) => shots && p.screenshot({ path: `${shots}/${name}.png` });
const shown = (p: Page, css: string) => p.locator(css).first().isVisible();

try {
  const ana = await open('Ana');
  await ana.click('text=Criar sala');
  const code = (await ana.textContent('.invite strong'))!;
  await ana.click('.option:has-text("inicial") [role=radio]:has-text("1.000")');
  const beto = await open('Beto', `#${code}`, { width: 390, height: 844 });
  await beto.click('text=Entrar na partida');
  const eva = await open('Eva', `#${code}`);
  await eva.click('text=Só assistir');
  await ana.waitForSelector('.crowd-line:has-text("Eva")');
  await ana.click('text=Começar partida');
  for (const p of [ana, beto, eva]) await p.waitForSelector('.audience:has-text("Eva")');
  console.log('ok   todos veem quem está assistindo');

  const done = { disputa: 0, venda: 0, carta: 0 };
  const end = Date.now() + 9 * 60_000;
  while ((!done.disputa || !done.venda || !done.carta) && Date.now() < end) {
    for (const p of [ana, beto]) {
      if (await shown(p, 'dialog .next')) throw new Error(`a partida acabou antes: ${JSON.stringify(done)}`);
      if (!done.carta && await shown(p, '.taking')) {
        done.carta++;
        assert.match((await eva.textContent('.taking h2'))!, /^(Ana|Beto) está pegando uma carta$/);
        await shot(eva, 'd-carta');
        console.log('ok   a plateia vê quem pega a carta');
      }
      if (await shown(p, '.picker small:has-text("Você deve")') && !(await shown(p, '.bar.quiet'))) {
        // Marca imóveis no próprio tabuleiro até a soma cobrir a dívida; só então o botão libera.
        const sell = p.locator('.picker button.main');
        assert.ok(await sell.isDisabled(), 'sem escolher nada, não vende');
        while (await sell.isDisabled()) await p.locator('.prices button[aria-pressed="false"]').first().click();
        await shot(p, 'd-venda');
        await sell.click();
        await ana.waitForSelector('.log li:has-text("quitou")', { state: 'attached' });
        await ana.waitForSelector('.log li:has-text("ao banco por")', { state: 'attached' });
        if (!done.venda++) console.log('ok   escolheu no tabuleiro, vendeu e pagou');
        continue;
      }
      const main = p.locator('.play:not([hidden]) button.main:not(:disabled), .play:not([hidden]) .choice:not(.main):not(:disabled), .play:not([hidden]) button:has-text("Agora não"), .bar:not(.quiet) button.main:not(:disabled)').first();
      if (!(await main.count())) continue;
      const label = (await main.textContent({ timeout: 500 }).catch(() => '')) ?? '';
      const [a, b] = p === ana ? [ana, beto] : [beto, ana];
      if (label.startsWith('Disputar') && !done.disputa) {
        await main.click();
        for (const q of [a, b, eva]) await q.waitForSelector('.duel:not([hidden])');
        // Cada um lança na sua vez até alguém ganhar duas rodadas.
        while (await shown(a, '.duel')) {
          for (const q of [a, b]) {
            const roll = q.locator('.bar:not(.quiet) button.main:has-text("da disputa")');
            if (await roll.count()) await roll.click({ timeout: 1000 }).catch(() => {});
          }
          const text = (await eva.textContent('.duel').catch(() => '')) ?? '';
          const drawn = /tirou (\d+)/.exec(text);
          assert.ok(!drawn || (+drawn[1] >= 2 && +drawn[1] <= 12), `soma impossível na disputa: ${text}`);
          const on = await eva.locator('.wins i.on').count();
          if (on && on !== done.disputa) { done.disputa = on; await shot(eva, `d-disputa${on}`); await shot(beto, `d-disputa-cel${on}`); }
          await a.waitForTimeout(120);
        }
        await eva.waitForSelector('.log li:has-text("ganhou a disputa")', { state: 'attached' });
        console.log(`ok   disputa decidida: ${(await eva.locator('.log li:has-text("ganhou a disputa")').first().textContent())}`);
        continue;
      }
      await main.click({ timeout: 1000 }).catch(() => {});
    }
    await ana.waitForTimeout(100);
  }
  assert.ok(done.disputa && done.venda && done.carta, `faltou acontecer: ${JSON.stringify(done)}`);
  assert.deepEqual(problems, []);
  console.log('ok');
} finally {
  await browser.close();
  srv.close();
}
