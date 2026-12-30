/** Preferências do navegador. Em quadro isolado o armazenamento pode lançar erro: segue sem guardar. */
const wrap = (area: () => Storage) => ({
  get(key: string): string | null {
    try { return area().getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { area().setItem(key, value); } catch { /* segue sem guardar */ }
  },
  remove(key: string) {
    try { area().removeItem(key); } catch { /* nada a apagar */ }
  },
});
export const store = wrap(() => localStorage);
export const tab = wrap(() => sessionStorage);
