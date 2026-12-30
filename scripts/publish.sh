#!/usr/bin/env bash
# Gera a versão sem servidor e a envia para o ramo gh-pages, de onde o GitHub Pages serve o jogo.
# SEM_PUSH=1 só monta o ramo local.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [ -n "$(git status --porcelain)" ]; then
  echo "Há mudanças sem commit: faça o commit antes de publicar." >&2
  exit 1
fi
npm run build:pages

parent=()
if [ -z "${SEM_PUSH:-}" ]; then
  # Falha de rede não pode passar por "ramo ainda não existe".
  if [ -n "$(git ls-remote origin refs/heads/gh-pages)" ]; then
    git fetch -q origin gh-pages
    parent=(-p "$(git rev-parse FETCH_HEAD)")
  fi
fi

page=$(git hash-object -w dist-pages/index.html)
empty=$(git hash-object -w --stdin </dev/null)
tree=$(printf '100644 blob %s\t.nojekyll\n100644 blob %s\tindex.html\n' "$empty" "$page" | git mktree)
version=$(node -p 'require("./package.json").version')
commit=$(git commit-tree "$tree" "${parent[@]}" -m "Barerangô $version ($(git rev-parse --short HEAD))")
git update-ref refs/heads/gh-pages "$commit"
[ -n "${SEM_PUSH:-}" ] || git push origin main gh-pages
