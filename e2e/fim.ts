/** Fim de partida: voltar ao lobby, entrar mais gente e começar outra. Uso: `npm run e2e:fim`. */
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { serve } from '../server/index.ts';

const shots = process.env.SHOTS;
// O relógio corre e joga por todos: a partida inteira cabe em segundos.
const srv = await serve(0, { speed: 60 });
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--use-angle=vulkan', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader'],
});
const problems: string[] = [];
async function open(name: string, hash = '') {
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 640 } })).newPage();
  // Quatro mesas 3D na mesma placa de vídeo se atropelam: aqui cada uma desenha 10 quadros por segundo.
  await page.addInitScript(() => {
    window.requestAnimationFrame = (f) => window.setTimeout(() => f(performance.now()), 100);
    window.cancelAnimationFrame = (id) => clearTimeout(id);
  });
  page.setDefaultTimeout(150_000);
  page.on('pageerror', (e) => problems.push(String(e.stack)));
  await page.goto(`http://localhost:${srv.port}/${hash}`);
  await page.waitForSelector('.front', { timeout: 60_000 });
  await page.fill('#nome', name);
  return page;
}
const over = (p: Page) => p.waitForSelector('dialog .next', { timeout: 400_000 });
const buttons = (p: Page) => p.locator('dialog .next button').allTextContents();

try {
  const ana = await open('Ana');
  await ana.click('text=Criar sala');
  const code = (await ana.textContent('.invite strong'))!;
  await ana.click('.option:has-text("Rodadas") [role=radio]:text-is("20")');
  assert.equal(await ana.textContent('.option:has-text("Negociar") [aria-checked=true]'), 'Não', 'negociar vem desligado');
  const [beto, caio, eva] = await Promise.all(['Beto', 'Caio', 'Eva'].map((n) => open(n, `#${code}`)));
  for (const p of [beto, caio]) {
    await p.click('text=Entrar na partida');
    await p.waitForSelector('.seats');
  }
  await eva.click('text=Só assistir');
  await eva.waitForSelector('text=Você está na plateia');
  await ana.click('text=Começar partida');
  await caio.waitForSelector('.person');
  await caio.click('[aria-label="Sair da partida"]');
  await caio.click('dialog >> text="Sair"');
  await caio.waitForSelector('.front');

  await Promise.all([ana, beto, eva].map(over));
  assert.deepEqual(await buttons(ana), ['Voltar ao lobby', 'Sair']);
  assert.deepEqual(await buttons(beto), ['Sair'], 'só o host decide');
  assert.match((await ana.textContent('dialog .next p'))!, /4 lugares livres/);
  assert.match((await beto.textContent('dialog .next p'))!, /Ana vai abrir o lobby/);
  await ana.keyboard.press('Escape');
  assert.equal(await ana.locator('dialog [aria-label="Fechar"]:visible').count(), 0, 'não há volta para a partida encerrada');
  assert.ok(await ana.locator('dialog .next').isVisible());
  if (shots) await Promise.all([ana.screenshot({ path: `${shots}/f-host.png` }), beto.screenshot({ path: `${shots}/f-beto.png` })]);

  // De volta à sala, o lugar de quem saiu está livre: a plateia senta e alguém novo entra pelo link.
  await ana.click('dialog >> text="Voltar ao lobby"');
  await Promise.all([ana, beto, eva].map((p) => p.waitForSelector('.seats')));
  assert.equal(await ana.locator('dialog').count(), 0);
  assert.equal(await ana.locator('.seats li.empty').count(), 4);
  if (shots) await ana.screenshot({ path: `${shots}/f-sala.png` });
  await eva.click('text=Sentar à mesa');
  const duda = await open('Duda', `#${code}`);
  await duda.click('text=Entrar na partida');
  await ana.waitForSelector('.seats li:has-text("Duda")');
  for (const left of [1, 0]) {
    await ana.click('text=Pôr o computador');
    await ana.waitForFunction((n) => document.querySelectorAll('.seats li.empty').length === n, left);
  }
  console.log('ok   voltou à sala, com gente nova nos lugares livres');

  await ana.click('text=Começar partida');
  await duda.waitForSelector('.person:nth-child(4) small:has-text("você")');
  await Promise.all([ana, beto, eva, duda].map(over));
  assert.match((await ana.textContent('dialog .next p'))!, /completa/);

  await ana.click('dialog >> text="Voltar ao lobby"');
  await Promise.all([ana, beto, eva, duda].map((p) => p.waitForSelector('.seats')));
  assert.equal(await ana.locator('.seats li.empty').count(), 0, 'todos continuam nos seus lugares');
  await ana.click('text=Começar partida');
  for (const p of [ana, beto, eva, duda]) await p.waitForFunction(() => !document.querySelector('dialog') && /Rodada [1-9] de/.test(document.querySelector('.round')?.textContent ?? ''));
  assert.equal(await duda.locator('.person').count(), 6);
  await Promise.all([ana, duda].map(over));
  console.log('ok   voltou ao lobby e começou outra, com a mesa limpa');
  assert.deepEqual(problems, []);
  console.log('ok');
} finally {
  await browser.close();
  srv.close();
}
