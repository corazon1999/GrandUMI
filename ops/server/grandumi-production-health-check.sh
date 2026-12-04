#!/usr/bin/env bash
set -Eeuo pipefail

state_dir=/var/lib/grandumi-ha
active_file="$state_dir/active-slot"
failure_file="$state_dir/health-failures"
lock_file="$state_dir/health.lock"
probe_confirmation_seconds=180
recovery_timeout_seconds="${GRANDUMI_PRODUCTION_RECOVERY_TIMEOUT_SECONDS:-600}"

[[ "$recovery_timeout_seconds" =~ ^[0-9]+$ ]] || {
  logger -t grandumi-health "恢复等待上限必须是整数秒：$recovery_timeout_seconds"
  exit 1
}
(( recovery_timeout_seconds >= 60 && recovery_timeout_seconds <= 600 )) || {
  logger -t grandumi-health "恢复等待上限必须在 60 到 600 秒之间：$recovery_timeout_seconds"
  exit 1
}

mkdir -p "$state_dir"
exec 9>"$lock_file"
flock -n 9 || exit 0

active="$(cat "$active_file" 2>/dev/null || echo a)"
[[ "$active" == a || "$active" == b ]] || active=a
if [[ "$active" == a ]]; then port=8080; else port=8082; fi
unit="grandumi-production-backend@$active.service"

reset_health_state() {
  printf '0\n' > "$failure_file"
}

monotonic_seconds() {
  local uptime_seconds ignored
  read -r uptime_seconds ignored < /proc/uptime || return 1
  uptime_seconds="${uptime_seconds%%.*}"
  [[ "$uptime_seconds" =~ ^[0-9]+$ ]] || return 1
  printf '%s\n' "$uptime_seconds"
}

capture_backend_identity() {
  expected_pid="$(systemctl show "$unit" --property MainPID --value 2>/dev/null || true)"
  expected_invocation="$(systemctl show "$unit" --property InvocationID --value 2>/dev/null || true)"
  [[ "$expected_pid" =~ ^[1-9][0-9]*$ \
      && "$expected_invocation" =~ ^[0-9a-f]{32}$ ]]
}

backend_identity_is_current() {
  local current_pid current_invocation
  current_pid="$(systemctl show "$unit" --property MainPID --value 2>/dev/null || true)"
  current_invocation="$(systemctl show "$unit" --property InvocationID --value 2>/dev/null || true)"
  [[ "$current_pid" == "$expected_pid" && "$current_invocation" == "$expected_invocation" ]]
}

# 返回 1 表示同一进程超时未恢复，返回 2 表示无法继续确认原进程或时间窗口。
wait_for_backend_live() {
  local timeout_seconds="$1" context="$2"
  local started_at current_time elapsed=0 next_progress=30

  started_at="$(monotonic_seconds)" || {
    logger -t grandumi-health "无法读取单调时钟，结束槽位 $active 的恢复等待"
    return 2
  }

  while (( elapsed < timeout_seconds )); do
    if curl -fsS --connect-timeout 1 --max-time 2 \
        "http://127.0.0.1:$port/live" >/dev/null 2>&1; then
      reset_health_state
      logger -t grandumi-health \
        "槽位 $active $context 后恢复，等待 ${elapsed} 秒"
      return 0
    fi
    if ! systemctl is-active --quiet "$unit"; then
      logger -t grandumi-health "槽位 $active 在 $context 期间停止运行"
      return 2
    fi
    if ! backend_identity_is_current; then
      logger -t grandumi-health "槽位 $active 在 $context 期间发生进程世代变化，原 PID：$expected_pid"
      return 2
    fi
    if (( elapsed >= next_progress )); then
      logger -t grandumi-health \
        "槽位 $active 仍在 $context，已等待 ${elapsed}/${timeout_seconds} 秒"
      next_progress=$((next_progress + 30))
    fi
    sleep 1
    current_time="$(monotonic_seconds)" || {
      logger -t grandumi-health "无法读取单调时钟，结束槽位 $active 的恢复等待"
      return 2
    }
    if (( current_time < started_at )); then
      logger -t grandumi-health "单调时钟发生回退，结束槽位 $active 的恢复等待"
      return 2
    fi
    elapsed=$((current_time - started_at))
  done

  logger -t grandumi-health \
    "槽位 $active 在 $context 的 ${timeout_seconds} 秒窗口内未恢复"
  return 1
}

attempt_failover() {
  if /usr/local/sbin/grandumi-production-switch --failover; then
    reset_health_state
    logger -t grandumi-health "已自动切换到本机备用槽位"
    exit 0
  fi

  logger -t grandumi-health "本机备用槽位切换失败，保留原槽位并等待下一轮检查"
  exit 1
}

# 自愈使用 /live，而不是会在容量保护触发时返回 503 的 /ready；满载不等于进程故障。
if probe_report="$(curl -fsS -o /dev/null --max-time 2 \
    --write-out 'HTTP=%{http_code} 连接=%{time_connect}s 首字节=%{time_starttransfer}s 总耗时=%{time_total}s' \
    "http://127.0.0.1:$port/live" 2>&1)"; then
  reset_health_state
  exit 0
else
  probe_status=$?
fi

failures="$(cat "$failure_file" 2>/dev/null || echo 0)"
[[ "$failures" =~ ^[0-9]+$ ]] || failures=0
failures=$((failures + 1))
printf '%s\n' "$failures" > "$failure_file"
logger -t grandumi-health "槽位 $active 存活检查失败（$failures/3，curl=$probe_status）：${probe_report//$'\n'/ }"
(( failures >= 3 )) || exit 0

# systemd 可能已经通过 Restart=always 拉起后端。进程仍在启动窗口时先保护当前
# Invocation，避免第三次健康检查再次 restart 并把持久房间恢复打回起点。
active_enter_usec="$(systemctl show "$unit" --property ActiveEnterTimestampMonotonic --value 2>/dev/null || true)"
now_monotonic="$(monotonic_seconds 2>/dev/null || true)"
if systemctl is-active --quiet "$unit" && capture_backend_identity; then
  if [[ "$active_enter_usec" =~ ^[0-9]+$ && "$now_monotonic" =~ ^[0-9]+$ ]] \
      && (( active_enter_usec > 0 )); then
    active_enter_seconds=$((active_enter_usec / 1000000))
    startup_age=$((now_monotonic - active_enter_seconds))
    if (( startup_age >= 0 && startup_age < recovery_timeout_seconds )); then
      remaining_seconds=$((recovery_timeout_seconds - startup_age))
      if wait_for_backend_live "$remaining_seconds" "现有启动恢复"; then
        exit 0
      fi
      attempt_failover
    fi
  fi

  # 本机 HTTP 超时时，既有对局仍可能继续。先复核同一进程，给短时卡顿留出恢复时间。
  if (( probe_status == 28 )); then
    logger -t grandumi-health "槽位 $active 进程 $expected_pid 仍在运行，开始 $probe_confirmation_seconds 秒超时复核"
    if wait_for_backend_live "$probe_confirmation_seconds" "存活探针超时复核"; then
      exit 0
    elif (( $? != 1 )); then
      reset_health_state
      exit 0
    fi
    if curl -fsS --max-time 2 "http://127.0.0.1:$port/live" >/dev/null; then
      reset_health_state
      logger -t grandumi-health "槽位 $active 在超时复核结束时恢复"
      exit 0
    fi
    if [[ "$(cat "$active_file" 2>/dev/null || echo a)" != "$active" ]] \
        || ! systemctl is-active --quiet "$unit" || ! backend_identity_is_current; then
      logger -t grandumi-health "槽位或进程已变化，交由下一轮存活检查"
      reset_health_state
      exit 0
    fi
  fi
elif (( probe_status == 28 )) && systemctl is-active --quiet "$unit"; then
  logger -t grandumi-health "槽位 $active 仍在运行，暂时无法确认进程身份，交由下一轮检查"
  exit 0
fi

# 成熟进程失活时只重启原槽一次，并固定 PID 与 InvocationID 等待完整恢复。
# 进程退出、自动重启或十分钟仍未监听都会立即结束等待，再尝试已知备用槽位。
logger -t grandumi-health "槽位 $active 存活检查持续失败，开始同槽自愈重启"
systemctl restart "$unit" || true
if systemctl is-active --quiet "$unit" && capture_backend_identity; then
  if wait_for_backend_live "$recovery_timeout_seconds" "同槽重启恢复"; then
    exit 0
  fi
fi

attempt_failover
