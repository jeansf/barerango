#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/env.sh"
cd "$ROOT/engine"
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/engine.wasm "$ROOT/shared/engine.wasm"
ls -l "$ROOT/shared/engine.wasm"
