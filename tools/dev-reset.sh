#!/usr/bin/env bash
# Local development: wipe and restart the database and the server, then move the Sunrise Valley test school and the Little
# Lanterns preschool in from their files through the console, as a real school moves in (tools/dataset). The server creates no sample content.
# Needs `pnpm install` and a built workspace (`pnpm build`) once. The admin runs separately: `pnpm --filter @tangent/admin dev`.
set -e
cd "$(dirname "$0")/.."
# This checkout's own folder, not its name: a sibling checkout (Tangent-console) shares the name and runs its own server.
W=$(pwd -W 2>/dev/null || pwd)
powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { (\$_.CommandLine -like '*${W}/*' -or \$_.CommandLine -like '*${W//\//\\}\\*') -and \$_.Name -in 'postgres.exe','node.exe' -and \$_.CommandLine -notlike '*vite*' -and \$_.CommandLine.Replace('\\', '/').Replace('${W}/', '') -notlike '*claude*' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }" >/dev/null 2>&1 || true
# (Claude's own programs are spared, but a checkout may itself live under .claude/worktrees: its path does not count.)
# Linux and macOS (CI): the same stop, by command line.
command -v powershell.exe >/dev/null 2>&1 || { pkill -f "tsx src/dev-cli.ts"; pkill -f "tsx src/main.ts"; pkill -x postgres; } >/dev/null 2>&1 || true
sleep 2
rm -rf .tangent-data
# A log left by the last run already says ready; waiting on it would race the new database.
rm -f /tmp/pg.log /tmp/server.log
[ -f .env ] || cp .env.example .env
(cd packages/db && TANGENT_PG_DIR="$PWD/../../.tangent-data/pg" TANGENT_PG_PORT=54329 nohup node node_modules/tsx/dist/cli.mjs src/dev-cli.ts > /tmp/pg.log 2>&1 &)
for i in $(seq 1 30); do grep -q ready /tmp/pg.log 2>/dev/null && break; sleep 1; done
(cd packages/db && node -e "import('pg').then(async ({default:pg})=>{const c=new pg.Client({connectionString:'postgres://tangent:tangent@127.0.0.1:54329/postgres'});await c.connect();await c.query('create database registry');await c.end()})")
(cd apps/server && set -a && . ../../.env && set +a && nohup node node_modules/tsx/dist/cli.mjs src/main.ts > /tmp/server.log 2>&1 &)
for i in $(seq 1 40); do curl -s localhost:4000/health >/dev/null 2>&1 && break; sleep 1; done
(set -a && . ./.env && set +a && node tools/dataset/load.mjs && node tools/dataset/load.mjs --school little-lanterns)
