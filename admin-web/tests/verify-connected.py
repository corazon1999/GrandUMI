"""用空目录创建可丢弃的业务库，验证正式域名契约及管理员动作。"""
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import sqlite3
import struct
import subprocess
import sys
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

dll = Path(sys.argv[1]).resolve(strict=True)
work = Path(sys.argv[2]).resolve()
work.mkdir(parents=True, exist_ok=False)
fixture = work / "data"
origin = "https://admin.grand-umi.com"
site = Path(__file__).resolve().parents[1]


def request(port, method, path, data=None, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=8)
    try:
        conn.request(method, path, body=json.dumps(data) if data is not None else None,
                     headers={"Content-Type": "application/json", **(headers or {})})
        res = conn.getresponse()
        raw = res.read()
        return res.status, json.loads(raw) if raw else None, res.getheader("Set-Cookie")
    finally:
        conn.close()


@contextmanager
def server(mode):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = {**os.environ, "GRANDUMI_ADMIN_MODE": mode, "GRANDUMI_ADMIN_PORT": str(port),
           "GRANDUMI_ADMIN_ENVIRONMENT": "production" if mode == "connected" else "local",
           "GRANDUMI_ADMIN_DEMO_DIR": str(fixture), "GRANDUMI_ADMIN_ACCOUNTS_DB": str(fixture / "demo-accounts.db"),
           "GRANDUMI_ADMIN_OPERATIONS_DB": str(fixture / "demo-operations.db"),
           "GRANDUMI_ADMIN_TOURNAMENTS_DB": str(fixture / "events.db")}
    proc = subprocess.Popen(["dotnet", str(dll)], cwd=site, env=env, stdout=subprocess.DEVNULL)
    try:
        for _ in range(120):
            if proc.poll() is not None:
                raise RuntimeError("验证服务提前退出")
            try:
                request(port, "GET", "/api/session")
                break
            except OSError:
                time.sleep(.15)
        else:
            raise RuntimeError("验证服务启动超时")
        yield port
    finally:
        proc.terminate()
        proc.wait(timeout=20)


with server("demo") as port:
    assert request(port, "GET", "/api/session")[1]["demo"]
with sqlite3.connect(fixture / "events.db") as db:
    db.execute("CREATE TABLE tournaments (id TEXT PRIMARY KEY, document TEXT NOT NULL)")

operator = "释迦"
password = secrets.token_hex(20)
salt = secrets.token_bytes(16)
digest = hashlib.pbkdf2_hmac("sha512", password.encode(), salt, 100000, 32)
encoded = base64.b64encode(bytes([1]) + struct.pack(">III", 2, 100000, 16) + salt + digest).decode()
now = int(time.time()*1000)
with sqlite3.connect(fixture / "demo-accounts.db") as db:
    db.execute("INSERT INTO shared_accounts VALUES(?,?,?,?,?,?)", (operator, operator, operator, now, now, now))
    db.execute("INSERT INTO shared_player_credentials VALUES(?,?,?,?)", (operator, encoded, now, now))
    db.execute("INSERT INTO shared_player_credentials VALUES(?,?,?,?)", ("SAIL_021", encoded, now, now))

with server("connected") as port:
    headers = {"Host": "admin.grand-umi.com", "Origin": origin, "X-GrandUMI-Admin": "1"}

    def call(path, data=None, code=200, extra=None):
        status, body, cookie = request(port, "POST" if data is not None else "GET", path, data, {**headers, **(extra or {})})
        assert status == code, (path, status, code)
        return body, cookie

    call("/internal/ready")
    call("/api/work/overview", code=401)
    call("/api/session", code=403, extra={"Host": "localhost"})
    call("/api/session/demo", {}, 404)
    login = {"account": operator, "password": password}
    call("/api/session/login", login, 403, {"Origin": "https://grand-umi.com"})
    call("/api/session/login", {**login,"password":"错误密码"}, 401)
    call("/api/session/login", {**login, "account":"sail_021"}, 401)
    _, cookie = call("/api/session/login", login)
    assert all(flag in cookie.lower() for flag in ["__host-", "httponly", "secure", "samesite=strict", "path=/"])
    headers["Cookie"] = cookie.split(";", 1)[0]
    overview, _ = call("/api/work/overview")
    case = overview["queue"][0]["caseId"]
    route = "/api/work/cases/" + case
    players, _ = call("/api/work/players", {"by":"player","query":"海风"})
    assert len(players) == 2
    call("/api/work/whitelist", code=404)
    reverse, _ = call("/api/work/players", {"by":"qq","query":"10000001"})
    assert len(reverse) == 1 and reverse[0]["account"] == "sail_021" and "qqCurrentlyWhitelisted" not in reverse[0]
    call("/api/work/events")
    call("/api/work/rules")
    action = {"status":"triaged", "assignee":operator, "note":"已核对复现资料", "requestId":str(uuid.uuid4())}
    call(route+"/transition", action)
    state, _ = call(route+"/transition", action)
    assert state["summary"]["status"] == "triaged"
    assert sum(e["requestId"] == action["requestId"] for e in state["events"]) == 1
    penalty = {"account":"sail_021", "kind":"mute", "reason":"隔离环境验证",
               "expiresAt":(datetime.now(timezone.utc)+timedelta(minutes=15)).isoformat(),"requestId":str(uuid.uuid4())}
    first, _ = call(route+"/penalties", penalty)
    second, _ = call(route+"/penalties", penalty)
    assert first["penaltyId"] == second["penaltyId"]
    call(route+"/penalties/"+first["penaltyId"]+"/revoke", {"note":"验证已结束","requestId":str(uuid.uuid4())})
    assert call("/api/work/audit/verify")[0]["valid"]
    call("/api/work/findings")
    with sqlite3.connect(fixture / "demo-accounts.db") as db:
        assert db.execute("SELECT COUNT(*) FROM shared_player_auth_sessions").fetchone()[0] == 0
        assert db.execute("SELECT last_login_at FROM shared_accounts WHERE account=?", (operator,)).fetchone()[0] == now
        db.execute("INSERT INTO shared_account_qq_bindings(account_key,qq,revision,bound_at,updated_at,updated_by) VALUES(?, '10000002',1,?,?,?)", (operator,now,now,operator))
    call("/api/work/overview", code=401)
print("通过：独立登录、正式域名、只读账号库、案件流转、处罚与撤销、重复请求、审计、权限失效及游戏会话隔离。")
