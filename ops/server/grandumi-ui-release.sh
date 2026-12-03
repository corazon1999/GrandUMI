#!/usr/bin/env bash
# 独立网页发布只读当前游戏服务。活动网页指针按完整部署基线隔离。
set -Eeuo pipefail
die() { echo "网页发布停止：$*" >&2; exit 1; }
environment="${1:-}"; action="${2:-}"; target="${3:-}"
[[ "$target" =~ ^[0-9a-f]{40}$ ]] || die "需要完整提交号"
[[ "$action" == publish || "$action" == rollback ]] || die "操作必须为 publish 或 rollback"

root=/var/lib/grandumi-ui
case "$environment" in
  test)
    repo=/opt/grandumi-test; app="$repo/opcgpro-web"
    backend_unit=grandumi-test-backend.service
    backend=8081; frontend=3001; host=test.grand-umi.com; assets="https://$host"
    # 测试发布由 deploy-test.sh 在同一进程继承已取得的文件描述符。
    if [[ "$action" == publish || "$(readlink /proc/self/fd/9 || true)" == /run/lock/grandumi-test-deploy.lock ]]; then
      [[ "$(readlink /proc/self/fd/9)" == /run/lock/grandumi-test-deploy.lock ]] || die "请使用 deploy-test.ps1 -FrontendOnly"
      flock -n 9 || die "测试发布锁已占用"
    else
      exec 9>/run/lock/grandumi-test-deploy.lock; flock -n 9 || die "测试服正在发布"
    fi ;;
  production)
    repo=/opt/grandumi; assets=https://assets.grand-umi.com
    case "$(cat /etc/grandumi/primary-domain-mode 2>/dev/null || echo legacy)" in
      legacy|root) host=grand-umi.com ;;
      ygo) host=ygo.grand-umi.com ;;
      *) die "正式服主域模式无效" ;;
    esac
    exec 9>/var/lib/grandumi-ha/switch.lock; flock -n 9 || die "完整发布正在切槽"
    slot="$(cat /var/lib/grandumi-ha/active-slot)"
    case "$slot" in a) backend=8080; frontend=3000 ;; b) backend=8082; frontend=3002 ;; *) die "活动槽无效" ;; esac
    backend_unit="grandumi-production-backend@$slot.service"
    app="$repo/slots/$slot/frontend" ;;
  *) die "环境必须为 test 或 production" ;;
esac

endpoint="http://127.0.0.1:$frontend"
backend_identity() {
  local invocation commit
  invocation="$(systemctl show --property=InvocationID --value "$backend_unit")" || return 1
  [[ "$invocation" =~ ^[0-9a-f]{32}$ ]] || return 1
  commit="$(curl -fsS --max-time 5 "http://127.0.0.1:$backend/version" | python3 -c 'import json,sys; print(json.load(sys.stdin)["commit"])')" || return 1
  printf '%s %s\n' "$commit" "$invocation"
}
identity="$(backend_identity)"
read -r backend_commit _ <<<"$identity"
[[ "$backend_commit" =~ ^[0-9a-f]{40}$ ]] || die "活动后端构建号无效"
status="$(curl -fsS --max-time 5 "$endpoint/ui-version.json")"
read -r baseline active < <(python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["baseline"], d["active"])' <<<"$status")
[[ "$baseline" =~ ^[0-9a-f]{40}$ && "$active" =~ ^[0-9a-f]{40}$ ]] || die "完整部署尚未安装网页版本入口"
state="$root/$environment/baselines/$baseline"
install -d -m 0755 "$state/available" "$state/released" "$root/versions"
if [[ "$action" == publish ]]; then
  if [[ "$environment" == production ]]; then
    git -C "$repo" fetch --quiet --no-tags https://github.com/corazon1999/GrandUMI.git refs/heads/main
    [[ "$(git -C "$repo" rev-parse FETCH_HEAD)" == "$target" ]] || die "目标不是远端 main"
    pending="$(git -C "$repo" ls-tree -r --name-only "$target" -- changelog-cache/pending)"
    [[ ! "$pending" =~ \.md ]] || die "正式发布前须汇总待发布日志"
    [[ "$(cat "$root/test/tested-ui" 2>/dev/null)" == "$target" ]] || die "目标尚未通过测试服网页发布验证"
    proof="$root/test/proofs/$target.json"
    [[ -f "$proof" ]] || die "缺少目标提交的测试服验证证明"
    node /opt/grandumi-test/tools/verification-proof.mjs verify --require-complete --proof "$proof" \
      --commit "$target" --tree "$(git -C "$repo" rev-parse "$target^{tree}")" --checksum "$(sha256sum "$proof" | cut -d' ' -f1)"
    test_active="$(curl -fsS --max-time 5 http://127.0.0.1:3001/ui-version.json | python3 -c 'import json,sys; print(json.load(sys.stdin)["active"])')"
    [[ "$test_active" == "$target" ]] || die "测试服当前网页与验证目标不同"
  fi
  # 兼容已回滚状态；基线到目标、当前网页到目标都须能证明只改展示。
  node "$app/scripts/ui-release-scope.cjs" "$repo" "$baseline" "$target"
  node "$app/scripts/ui-release-scope.cjs" "$repo" "$active" "$target"
  git -C "$repo" diff --quiet "$backend_commit" "$target" -- 服务端WebSocket protocol card-content 卡牌数据 \
    || die "目标版本与活动后端的协议、规则或数据不一致"
elif [[ "$target" != "$baseline" && ! -f "$state/released/$target" ]]; then
  die "只能退回本次完整部署下已经成功发布的网页"
fi

version="$environment-$target"
release="$root/versions/$version"
staging=""
cleanup() { if [[ -n "$staging" ]]; then rm -rf -- "$staging"; fi; }
trap cleanup EXIT
if [[ "$target" != "$baseline" ]]; then
  if [[ ! -d "$release" ]]; then
    [[ "$action" == publish ]] || die "回退构建不存在"
    # 以本机基线的实际占用估算安装、编译与保留版本需要的空间。
    required_kb="$(du -skL "$app/node_modules" "$app/.next" | awk '{n+=$1} END {print 2*n + 1048576}')"
    free_kb="$(df -Pk "$root/versions" | awk 'END {print $4}')"
    (( free_kb > required_kb )) || die "磁盘空间不足以构建并保留已有网页"
    staging="$(mktemp -d "$root/versions/.build-$version.XXXXXX")"
    chmod 0755 "$staging"
    mkdir "$staging/app"
    git -C "$repo" archive "$target:opcgpro-web" | tar -x -C "$staging/app"
    if [[ -f "$app/public/network-endpoints.json" ]]; then cp "$app/public/network-endpoints.json" "$staging/app/public/"; fi
    install -d -o grandumi -g grandumi "$staging/npm-cache"
    chown -R grandumi:grandumi "$staging/app"
    # 在独立目录使用目标锁文件；构建任务受资源配额约束，游戏进程不参与。
    systemd-run --quiet --wait --collect --pipe --uid=grandumi --slice=grandumi-build.slice \
      --property=CPUQuota=75% --property=MemoryMax=2G --property=Nice=10 \
      --working-directory="$staging/app" \
      --setenv=npm_config_cache="$staging/npm-cache" --setenv=NEXT_TELEMETRY_DISABLED=1 \
      --setenv=PATH="/opt/node/bin:/usr/local/bin:/usr/bin:/bin" \
      --setenv=GRANDUMI_UI_BUILD="$target" --setenv=NEXT_PUBLIC_GRANDUMI_COMMIT="$target" \
      --setenv=NEXT_PUBLIC_WS_URL="wss://$host/ws" --setenv=NEXT_PUBLIC_ASSET_ORIGIN="$assets" \
      /bin/bash -ec 'npm ci --no-audit --no-fund && npm run build'
    rm -rf -- "$staging/npm-cache"
    [[ -s "$staging/app/.next/BUILD_ID" ]] || die "网页构建不完整"
    printf 'CARD_BACK_API_URL=http://127.0.0.1:%s\n' "$backend" > "$staging/runtime.env"
    mv -T "$staging" "$release"; staging=""
  fi
  # 完整部署可能使用了相同提交但不同后端槽位，运行时 API 必须仍指向本次活动槽。
  grep -Fxq "CARD_BACK_API_URL=http://127.0.0.1:$backend" "$release/runtime.env" || die "历史构建绑定的后端槽不同"
  systemctl enable --now "grandumi-ui-$environment@$target.socket"
fi

probe() {
  local page html resource
  local probe_origin="$endpoint"
  local -a transport=()
  if [[ "$target" != "$baseline" ]]; then
    # 通过私有套接字预检，未验证的构建不对任何公开版本路径可见。
    transport=(--unix-socket "/run/grandumi-ui/$version.sock")
    probe_origin=http://localhost
  fi
  for page in home game; do
    html="$(curl "${transport[@]}" -fsS --max-time 30 "$probe_origin/ui/$target/$page")" || return 1
    resource="$(python3 -c 'import re,sys; m=re.search(r"""src="(/ui/""" + sys.argv[1] + r"""/_next/static/[^"]+\.js[^"]*)""",sys.stdin.read()); print(m[1] if m else "")' "$target" <<<"$html")"
    [[ -n "$resource" ]] && curl "${transport[@]}" -fsS --max-time 15 -o /dev/null "$probe_origin$resource" || return 1
  done
}
probe || die "目标首页、对局页或脚本资源验证失败"
[[ "$(backend_identity)" == "$identity" ]] || die "构建期间后端身份发生变化"
set_active() { printf '%s\n' "$1" > "$state/active.next"; mv -fT "$state/active.next" "$state/active"; }
if [[ "$target" != "$baseline" ]]; then touch "$state/available/$target"; fi
set_active "$target"
if ! curl -fsS --max-time 5 -D - -o /dev/null "$endpoint/home" | tr -d '\r' | grep -Fxi "Location: /ui/$target/home" >/dev/null \
    || ! curl -fsS --max-time 15 -o /dev/null "$endpoint/ui/$target/game" \
    || [[ "$(backend_identity)" != "$identity" ]]; then
  set_active "$active"; die "入口验证失败，已恢复原网页版本"
fi
touch "$state/released/$target"
echo "网页入口已切换到 $target，对局后端 $identity"
