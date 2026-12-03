#!/usr/bin/env bash
set -eu
if [[ -f scripts/ui-server.cjs && -f .next/required-server-files.json ]] && /opt/node/bin/node -e 'process.exit(/^\/ui\/[a-f0-9]{40}$/.test(require("./.next/required-server-files.json").config.basePath) ? 0 : 1)'; then
  case "$1:$2" in
    production:3000) export CARD_BACK_API_URL=http://127.0.0.1:8080 ;;
    production:3002) export CARD_BACK_API_URL=http://127.0.0.1:8082 ;;
    test:3001) export CARD_BACK_API_URL=http://127.0.0.1:8081 ;;
    *) echo "网页端口与部署环境不符" >&2; exit 1 ;;
  esac
  exec /opt/node/bin/node scripts/ui-server.cjs "$1" "$2"
fi
# 历史完整发布包及其 A/B 回退仍使用原有启动方式。
exec /opt/node/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$2"
