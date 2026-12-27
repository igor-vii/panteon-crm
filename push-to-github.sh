#!/usr/bin/env bash
# Пантеон → GitHub одним запуском.
# Ключ обёрнут: скрытый ввод → переменная окружения → память процесса.
# Он не пишется в файлы, в git-конфиг, в URL и не выводится на экран.
#
# Что делает:
#   1) узнаёт твой логин по токену
#   2) создаёт приватный репозиторий «panteon» (если ещё нет)
#   3) коммитит и пушит весь комплект (CRM + MCP-сервер)
#
# Токен: GitHub → Settings → Developer settings → Personal access tokens,
# права repo (classic) или Contents/Administration: read+write (fine-grained).
set -euo pipefail
cd "$(dirname "$0")"

REPO_NAME="${REPO_NAME:-panteon}"

# --- 1. Токен: скрытый ввод или переменная окружения ---
if [ -z "${GITHUB_TOKEN:-}" ]; then
  printf 'Вставь GitHub-токен (ввод скрыт, сохраняется только в памяти): '
  read -rs GITHUB_TOKEN
  printf '\n'
  export GITHUB_TOKEN
fi
[ -n "${GITHUB_TOKEN}" ] || { echo 'Токен пуст — выход.'; exit 1; }

# --- 2. Логин по токену ---
OWNER=$(curl -s -H "Authorization: Bearer ${GITHUB_TOKEN}" https://api.github.com/user \
  | sed -n 's/.*"login"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1)
[ -n "$OWNER" ] || { echo 'Не удалось узнать аккаунт — проверь токен.'; exit 1; }
echo "→ Аккаунт: ${OWNER}"

# --- 3. Приватный репозиторий (уже существует — не страшно) ---
echo "→ Проверяю/создаю репозиторий ${OWNER}/${REPO_NAME}…"
CODE=$(curl -s -o /tmp/gh-create.json -w '%{http_code}' -X POST \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/user/repos \
  -d "{\"name\":\"${REPO_NAME}\",\"private\":true,\"description\":\"Пантеон — личная CRM (Аргус · Зевс · Секретариат): один HTML-файл + MCP-сервер\"}")
case "$CODE" in
  201) echo "  репозиторий создан (приватный)";;
  409|422) echo "  уже существует — ок";;
  *) echo "  ошибка $CODE:"; cat /tmp/gh-create.json; echo; exit 1;;
esac
rm -f /tmp/gh-create.json

# --- 4. Коммит ---
git init -q -b main 2>/dev/null || git init -q
git add -A
git -c user.name="${OWNER}" -c user.email="${OWNER}@users.noreply.github.com" \
  commit -qm "Пантеон v1.2: CRM в одном файле + MCP-сервер для ИИ-ассистента" || true

# --- 5. Пуш: токен подаётся через credential-хелпер из окружения,
#        в URL и в конфиг не попадает, в выводе не отображается ---
echo "→ Пушу…"
git -c 'credential.helper=!f() { echo username=x-access-token; echo password=${GITHUB_TOKEN}; }; f' \
  push -q -f "https://github.com/${OWNER}/${REPO_NAME}.git" main

unset GITHUB_TOKEN
echo
echo "✅ Готово: https://github.com/${OWNER}/${REPO_NAME}"
echo "   CRM: panteon-crm.html · MCP: panteon-mcp/ (инструкция — panteon-mcp/README.md)"
