import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** Código da build: sai do conteúdo do jogo, então é o mesmo em todos os lugares publicados do mesmo código. */
function build() {
  const sum = createHash('sha256');
  const files = ['client', 'shared'].flatMap((d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`)).sort();
  for (const f of files) sum.update(f).update(readFileSync(f));
  return sum.digest('hex').slice(0, 7);
}
const version = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
const day = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/**
 * Três versões:
 * - padrão (`dist`): salas pelo servidor de `server/`;
 * - `--mode pages` (`dist-pages`): um HTML só, com salas de navegador para navegador, para o github.io;
 * - `--mode single` (`dist-single`): um HTML só com o treino, que não usa a rede.
 */
export default defineConfig(({ mode }) => {
  const single = mode === 'single' || mode === 'pages';
  const net = { single: 'none', pages: 'peer' }[mode] ?? 'server';
  return {
    root: 'client',
    define: { __NET__: JSON.stringify(net), __VERSION__: JSON.stringify(`Versão ${version}, build ${build()}, ${day}`) },
    plugins: single ? [viteSingleFile()] : [],
    build: {
      outDir: single ? `../dist-${mode}` : '../dist',
      emptyOutDir: true,
      chunkSizeWarningLimit: 900,
      assetsInlineLimit: single ? 100_000_000 : 4096,
    },
    server: { host: true, proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
  };
});
