#!/bin/bash
# 仅由独立的 systemd 临时服务运行，不接管现有站点或守护进程。
set -euo pipefail
umask 077
[[ "$RUNTIME_DIRECTORY" = /run/grandumi-shardlab-* && "$PWD" = /tmp/grandumi-shardlab-* && "$EUID" != 0 ]]
[[ "$1" =~ ^[0-9.]+$ && "$2" =~ ^[1-4]$ && "$3" =~ ^[0-9]+$ ]]
export GRANDUMI_TEST_TEMP_ROOT="$PWD" HOME="$PWD" DOTNET_CLI_TELEMETRY_OPTOUT=1
export TMPDIR="$PWD" DOTNET_PROCESSOR_COUNT=2
/opt/dotnet/dotnet ShardLab.dll 18600 "$2" "$3" >laboratory.log 2>&1 &
lab=$!
trap 'kill -TERM "$lab" 2>/dev/null || true' EXIT
for i in {1..150}; do
    if ! kill -0 "$lab" 2>/dev/null; then head -12 laboratory.log; exit 1; fi
    if curl -fs --max-time 2 http://127.0.0.1:18600/lab | grep -q grandumi-shard-lab-v1; then break; fi
    sleep 1
done
curl -fs http://127.0.0.1:18600/lab | grep -q grandumi-shard-lab-v1
curl -fs http://127.0.0.1:18601/version | grep -Eq '"nodeId":"shard-[0-9a-f]{32}-0"'
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout key -out cert -subj /CN=shardlab \
    -addext 'subjectAltName=IP:154.94.235.179' 2>/dev/null
token=$(openssl rand -hex 16)
cat > nginx.conf <<END
pid nginx.pid;
error_log ingress-errors.log warn;
events { worker_connections 4096; }
http {
    access_log off;
    client_body_temp_path body;
    proxy_temp_path proxy;
    fastcgi_temp_path fastcgi;
    uwsgi_temp_path uwsgi;
    scgi_temp_path scgi;
    server {
        listen 28641 ssl;
        ssl_certificate cert;
        ssl_certificate_key key;
        ssl_protocols TLSv1.2 TLSv1.3;
        allow $1;
        deny all;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 100s;
        location = /$token/edge/ws { proxy_pass http://127.0.0.1:18600/ws; }
        location = /$token/edge/metrics { proxy_pass http://127.0.0.1:18600/metrics; }
        location = /$token/direct/ws { proxy_pass http://127.0.0.1:18601/ws; }
        location = /$token/direct/metrics { proxy_pass http://127.0.0.1:18601/metrics; }
        location / { return 404; }
    }
}
END
/usr/sbin/nginx -p "$PWD/" -c nginx.conf -e stderr -g 'daemon off;' &
ingress=$!
sleep 1
kill -0 "$ingress"
cp cert "$RUNTIME_DIRECTORY/cert"
echo "$token" > "$RUNTIME_DIRECTORY/endpoint"
echo '隔离网关与直连对照入口已就绪。'
wait -n "$lab" "$ingress"
exit 1
