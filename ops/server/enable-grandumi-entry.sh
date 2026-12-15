#!/usr/bin/env bash
# 独立安装自动选线入口。正式服的游戏进程、活动版本和已有证书保持原样。
set -Eeuo pipefail
die() { echo "$*" >&2; exit 1; }
cd "$(dirname "$(realpath "$0")")"
domain=go.grand-umi.com
sites=/etc/nginx/sites-available
enabled=/etc/nginx/sites-enabled
snippets=/etc/nginx/snippets
web=/var/www/grandumi-entry
[[ "$EUID" == 0 && "$(cat /etc/grandumi/primary-domain-mode)" == root ]] || die "请在主域为 grand-umi.com 的服务器上使用管理员运行"
exec 9>/var/lib/grandumi-ha/switch.lock
flock -n 9 || die "正式服正在发布"
nginx -t
systemctl is-active --quiet certbot.timer || die "证书续期未启用"
[[ ! -L "$web" ]] || die "选线目录不能为符号链接"

# 仅允许向两个已核验的站点增加可选引用，禁止用模板覆盖现场的其他变更。
for name in grandumi-production grandumi-backup; do
    [[ "$(readlink -f "$enabled/$name")" == "$sites/$name" ]] || die "未找到活动站点 $name"
    strip_entry() { sed '/include .*grandumi-entry-.*\.conf;/d' "$1"; }
    cmp -s <(strip_entry "$sites/$name") <(strip_entry "$name.nginx") || die "$name 与已验证模板不一致"
done
link="$enabled/grandumi-entry"
[[ ! -e "$link" && ! -L "$link" || "$(readlink "$link")" == "$sites/grandumi-entry" ]] || die "已有其他选线站点"
ipv4() { getent ahostsv4 "$1" | awk '{print $1}' | sort -u; }
address="$(ipv4 "$domain")"
[[ "$address" =~ ^[0-9.]+$ && "$address" == "$(ipv4 direct.grand-umi.com)" && "$address" == "$(ipv4 backup.grand-umi.com)" ]] \
    || die "选线入口与备用站应使用已核验的直连地址"
ip -o -4 addr show scope global | awk '{split($4,a,"/"); print a[1]}' | grep -Fx "$address" >/dev/null || die "直连地址不属于本机"
main="$(ipv4 grand-umi.com)"
[[ -n "$main" ]] && ! grep -Fx "$address" <<<"$main" >/dev/null || die "主站与直连解析未分开"
[[ -z "$(dig +short AAAA "$domain" | grep ':' || true)" ]] || die "选线入口存在未核验的 IPv6 记录"

certbot certonly --webroot --webroot-path /var/www/certbot --cert-name "$domain" --domain "$domain" \
    --non-interactive --keep-until-expiring --key-type rsa --rsa-key-size 2048 \
    --no-directory-hooks --deploy-hook 'nginx -t && systemctl reload nginx'
cert="/etc/letsencrypt/live/$domain"
openssl verify -verify_hostname "$domain" -untrusted "$cert/chain.pem" "$cert/cert.pem"

previous="$(mktemp -d)"
files=("$sites/grandumi-production" "$sites/grandumi-backup" "$sites/grandumi-entry"
       "$snippets/grandumi-entry-main.conf" "$snippets/grandumi-entry-page.conf"
       "$snippets/grandumi-entry-probe.conf" "$web/index.html")
restore=0
cleanup() {
    if [[ "$restore" == 1 ]]; then
        echo "选线入口验证失败，恢复原有站点" >&2
        [[ -e "$previous/enabled" ]] || rm -f "$link"
        for file in "${files[@]}"; do
            if [[ -f "$previous/${file##*/}" ]]; then
                cp -p "$previous/${file##*/}" "$file"
            else
                rm -f "$file"
            fi
        done
        nginx -t && systemctl reload nginx
    fi
    rm -f "$previous"/*
    rmdir "$previous"
}
trap cleanup EXIT
for file in "${files[@]}"; do
    [[ ! -L "$file" ]] || die "目标文件不能为符号链接"
    if [[ -f "$file" ]]; then cp -p "$file" "$previous/"; fi
done
if [[ -L "$link" ]]; then touch "$previous/enabled"; fi
# 单文件内联脚本无需额外网络请求，且仅允许执行与发布内容一致的脚本。
script_hash="$(python3 -c '
import re, hashlib, base64
script, = re.findall(rb"<script>(.*?)</script>", open("grandumi-entry.html", "rb").read(), re.S)
print(base64.b64encode(hashlib.sha256(script).digest()).decode())
')"
install -d -m 0755 "$web"
restore=1
install -m 0644 grandumi-entry.html "$web/index.html"
sed "s|__SCRIPT_HASH__|$script_hash|" grandumi-entry-page.nginx > "$snippets/grandumi-entry-page.conf"
for part in main probe; do
    install -m 0644 "grandumi-entry-$part.nginx" "$snippets/grandumi-entry-$part.conf"
done
for name in grandumi-production grandumi-backup grandumi-entry; do
    install -m 0644 "$name.nginx" "$sites/$name"
done
if [[ ! -L "$link" ]]; then ln -s "$sites/grandumi-entry" "$link"; fi
nginx -t
systemctl reload nginx

probe() {
    curl --noproxy '*' --resolve "$1:443:127.0.0.1" --connect-timeout 3 --max-time 10 \
        -fsS -H 'Accept: text/html' "https://$1$2" "${@:3}"
}
for attempt in {1..10}; do
    if probe "$domain" / 2>/dev/null | cmp -s - grandumi-entry.html; then break; fi
    sleep 1
done
for host in "$domain" grand-umi.com; do
    probe "$host" / | cmp -s - grandumi-entry.html || die "$host 未提供自动选线页"
done
for host in grand-umi.com backup.grand-umi.com; do
    active="$(probe "$host" /entry-check.json | python3 -c 'import json,sys; print(json.load(sys.stdin)["active"])')"
    [[ "$active" =~ ^[0-9a-f]{40}$ ]] || die "网页版本无效"
    [[ "$(probe "$host" /home -o /dev/null -w '%{redirect_url}')" == "https://$host/ui/$active/home" ]] || die "$host 手动入口失效"
    probe "$host" "/ui/$active/home" -o /dev/null
done
probe direct.grand-umi.com /backend/ready -o /dev/null
restore=0
echo "自动选线已完成本机验证，请继续验收公网浏览器"
