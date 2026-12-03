#!/usr/bin/env bash
# 使用完整基线已安装的门禁，显式热更不会执行目标提交中的发布脚本。
set -Eeuo pipefail
die() { echo "测试服网页发布停止：$*" >&2; exit 1; }
repo=/opt/grandumi-test
target="$1"; verification_proof="$2"; verification_checksum="$3"
[[ "$target" =~ ^[0-9a-f]{40}$ && "$verification_checksum" =~ ^[0-9a-f]{64}$ ]] || die "提交号或证明摘要无效"
short="$(cut -c1-12 <<<"$target")"
[[ "$verification_proof" == "/tmp/grandumi-test-$short.verify.json" && -f "$verification_proof" && ! -L "$verification_proof" ]] || die "验证证明路径无效"
if [[ "$(readlink /proc/self/fd/9 || true)" != /run/lock/grandumi-test-deploy.lock ]]; then
  exec 9>/run/lock/grandumi-test-deploy.lock
fi
flock -n 9 || die "其他测试部署正在执行"
trap 'rm -f -- "$verification_proof"' EXIT
[[ "$(git -C "$repo" rev-parse refs/remotes/origin/main)" == "$target" ]] || die "目标与已导入的 main 不符"
[[ -x /usr/local/sbin/grandumi-ui-test-release ]] || die "请先用完整流程安装网页热更基线"
node "$repo/tools/verification-proof.mjs" verify --proof "$verification_proof" --commit "$target" \
  --tree "$(git -C "$repo" rev-parse "$target^{tree}")" --checksum "$verification_checksum" || die "网页热更验证证明无效"
previous="$(curl -fsS --max-time 5 http://127.0.0.1:3001/ui-version.json | python3 -c 'import json,sys; print(json.load(sys.stdin)["active"])')"
/usr/local/sbin/grandumi-ui-test-release test publish "$target"
# 完整部署的 test-deployed 与 test-verified 保持成对，仅记录独立热更的外网验收。
external="https://test.grand-umi.com"
if ! observed="$(curl -fsS --max-time 15 "$external/ui-version.json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["active"])')" \
    || [[ "$observed" != "$target" ]] \
    || ! curl -fsSL --max-time 20 -o /dev/null "$external/ui/$target/home"; then
  /usr/local/sbin/grandumi-ui-test-release test rollback "$previous"
  die "测试服外网验证失败，已恢复先前网页入口"
fi
install -d -m 0755 /var/lib/grandumi-ui/test/proofs
install -m 0600 "$verification_proof" "/var/lib/grandumi-ui/test/proofs/$target.json.next"
mv "/var/lib/grandumi-ui/test/proofs/$target.json.next" "/var/lib/grandumi-ui/test/proofs/$target.json"
echo "$target" > /var/lib/grandumi-ui/test/tested-ui.next
mv /var/lib/grandumi-ui/test/tested-ui.next /var/lib/grandumi-ui/test/tested-ui
