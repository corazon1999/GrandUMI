#!/usr/bin/env bash
set -Eeuo pipefail
environment="$1"
[[ "$environment" == test || "$environment" == production ]] || exit 1
here="$(cd "$(dirname "$0")" && pwd)"
for kind in socket service; do
  sed "s/UI_ENVIRONMENT/$environment/g" "$here/grandumi-ui@.$kind" > "/etc/systemd/system/grandumi-ui-$environment@.$kind.next"
  mv -f "/etc/systemd/system/grandumi-ui-$environment@.$kind.next" "/etc/systemd/system/grandumi-ui-$environment@.$kind"
done
install -m 0755 "$here/grandumi-ui-start.sh" "/usr/local/sbin/grandumi-ui-$environment-start"
install -m 0755 "$here/grandumi-ui-release.sh" "/usr/local/sbin/grandumi-ui-$environment-release"
if [[ "$environment" == test ]]; then
  install -m 0755 "$here/grandumi-ui-test-verified.sh" /usr/local/sbin/grandumi-ui-test-verified
fi
systemctl daemon-reload
