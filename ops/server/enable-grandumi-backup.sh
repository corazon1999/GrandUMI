#!/usr/bin/env bash
# 在现有正式服独立启用备用网页。只操作本站配置，不切换发布槽位。
set -Eeuo pipefail
die() { echo "$*" >&2; exit 1; }
domain=backup.grand-umi.com
source_dir="$(dirname "$(realpath "$0")")"
source_config="$source_dir/grandumi-backup.nginx"
auth_config="$source_dir/grandumi-backup-auth.nginx"
auth_snippet=/etc/nginx/snippets/grandumi-backup-auth.conf
available=/etc/nginx/sites-available/grandumi-backup
enabled=/etc/nginx/sites-enabled/grandumi-backup
webroot=/var/www/certbot

[[ "$EUID" == 0 && -f "$source_config" && -f "$auth_config" ]] || die "请在服务器上以管理员身份运行，保留同目录站点模板"
[[ "$(cat /etc/grandumi/primary-domain-mode)" == root ]] || die "仅支持当前正式服主域模式"
exec 9>/var/lib/grandumi-ha/switch.lock
flock -n 9 || die "正在切换正式服版本，请稍后重试"
[[ ! -e "$enabled" && ! -L "$enabled" || "$(readlink "$enabled")" == "$available" ]] || die "已有其他备用站配置"
[[ ! -L "$available" && ! -L "$auth_snippet" ]] || die "站点文件不能是符号链接"
nginx -t
systemctl is-active --quiet certbot.timer || die "证书自动续期未启用"

ipv4() { getent ahostsv4 "$1" | awk '{print $1}' | sort -u; }
ip4="$(ipv4 "$domain")"
[[ "$ip4" =~ ^[0-9.]+$ && "$ip4" == "$(ipv4 direct.grand-umi.com)" ]] || die "备用站须单独解析到香港直连 IPv4"
ip -o -4 addr show scope global | awk '{split($4,a,"/");print a[1]}' | grep -Fx "$ip4" >/dev/null || die "直连地址不属于本机"
main_ips="$(ipv4 grand-umi.com)"
[[ -n "$main_ips" ]] && ! grep -Fx "$ip4" <<<"$main_ips" >/dev/null || die "主站和备用站没有分开解析"
[[ -z "$(dig +short AAAA "$domain" | grep ':' || true)" ]] || die "备用站存在未经核验的 IPv6 线路"

# 现有默认站点已开放 HTTP-01。沿用本机证书账户，独立续期，不调用其他站点的部署钩子。
certbot certonly --webroot --webroot-path "$webroot" --cert-name "$domain" --domain "$domain" \
    --non-interactive --keep-until-expiring --key-type rsa --rsa-key-size 2048 \
    --no-directory-hooks --deploy-hook 'nginx -t && systemctl reload nginx'
cert_dir="/etc/letsencrypt/live/$domain"
openssl verify -verify_hostname "$domain" -untrusted "$cert_dir/chain.pem" "$cert_dir/cert.pem"

previous="$(mktemp -d)"
restore=0
cleanup() {
    if [[ "$restore" == 1 ]]; then
        echo "备用站未通过验证，恢复原先配置" >&2
        if [[ -f "$previous/site" ]]; then
            install -m 0644 "$previous/site" "$available"
        else
            rm -f "$available"
        fi
        [[ -f "$previous/enabled" ]] || rm -f "$enabled"
        if [[ -f "$previous/auth" ]]; then
            install -m 0644 "$previous/auth" "$auth_snippet"
        else
            rm -f "$auth_snippet"
        fi
        nginx -t && systemctl reload nginx
    fi
    rm -f "$previous/site" "$previous/enabled" "$previous/auth"
    rmdir "$previous"
}
trap cleanup EXIT
if [[ -f "$available" ]]; then cp "$available" "$previous/site"; fi
if [[ -f "$auth_snippet" ]]; then cp "$auth_snippet" "$previous/auth"; fi
if [[ -L "$enabled" ]]; then touch "$previous/enabled"; fi
restore=1
install -m 0644 "$auth_config" "$auth_snippet"
install -m 0644 "$source_config" "$available"
if [[ ! -L "$enabled" ]]; then ln -s "$available" "$enabled"; fi
nginx -t
systemctl reload nginx

probe() {
    curl --noproxy '*' --resolve "$domain:443:127.0.0.1" -fsS --connect-timeout 3 --max-time 15 "$@"
}
# 平滑重载后旧进程可能还在处理最后一个连接。
for attempt in {1..10}; do
    if probe "https://$domain/backend/ready" -o /dev/null 2>/dev/null; then break; fi
    sleep 1
done
probe "https://$domain/backend/ready" -o /dev/null
home="$(probe -o /dev/null -w '%{redirect_url}' "https://$domain/")"
[[ "$home" =~ ^https://backup\.grand-umi\.com/ui/[0-9a-f]{40}/home$ ]] || die "备用入口未进入同源活动网页"
[[ "$(probe -o /dev/null -w '%{http_code}' "$home")" == 200 ]] || die "备用首页加载失败"
probe "https://$domain/sprites-thumb/CardBack.webp" -o /dev/null
probe "https://$domain/network-endpoints.json" | python3 -c '
import json, sys
config = json.load(sys.stdin)
urls = [item["url"] for item in config["endpoints"] if item.get("enabled", True)]
if "backup.grand-umi.com" not in config["hosts"] or urls[:2] != ["wss://direct.grand-umi.com/ws", "wss://grand-umi.com/ws"]:
    sys.exit("备用站未取得正式服直连优先清单")
'
restore=0
echo "备用站已通过本机校验，请继续验证公网入口：$home"
