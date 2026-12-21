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
game_dir = work / "game"
game_socket = work / "game.sock"
child_env = {name: value for name, value in os.environ.items() if not name.startswith("GRANDUMI_")}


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


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@contextmanager
def server(mode, maintenance=False):
    port = free_port()
    env = {**child_env, "GRANDUMI_ADMIN_MODE": mode, "GRANDUMI_ADMIN_PORT": str(port),
           "GRANDUMI_ADMIN_ENVIRONMENT": "production" if mode == "connected" and not maintenance else "local",
           "GRANDUMI_ADMIN_DEMO_DIR": str(fixture), "GRANDUMI_ADMIN_ACCOUNTS_DB": str(fixture / "demo-accounts.db"),
           "GRANDUMI_ADMIN_OPERATIONS_DB": str(fixture / "demo-operations.db"),
           "GRANDUMI_ADMIN_TOURNAMENTS_DB": str(fixture / "events.db")}
    if maintenance:
        env["GRANDUMI_ADMIN_GAME_SOCKET"] = str(game_socket)
        env["GRANDUMI_ADMIN_OPERATIONS_DB"] = str(game_dir / "operations-center.db")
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
    studio = "/api/work/card-translator/"
    for path in ("index.html", "index.html?vision=1", "studio.js", "studio.css", "sample.jpg", "access", "reference?number=EB06-034"):
        call(studio + path, code=401)
    call("/api/session", code=403, extra={"Host": "localhost"})
    call("/api/session/demo", {}, 404)
    login = {"account": operator, "password": password}
    call("/api/session/login", login, 403, {"Origin": "https://grand-umi.com"})
    call("/api/session/login", {**login,"password":"错误密码"}, 401)
    call("/api/session/login", {**login, "account":"sail_021"}, 401)
    call(studio + "access", code=401)
    _, cookie = call("/api/session/login", login)
    assert all(flag in cookie.lower() for flag in ["__host-", "httponly", "secure", "samesite=strict", "path=/"])
    headers["Cookie"] = cookie.split(";", 1)[0]
    assert call(studio + "access")[0]["account"] == operator
    assert call(studio + "reference?number=EB06-034")[0]["name"] == "克罗卡斯"
    call(studio + "reference?number=EB99-999", code=400)
    call(studio + "cards.json", code=404)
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
    call(studio + "studio.js", code=401)
    call("/api/work/overview", code=401)
print("通过：独立登录、正式域名、只读账号库、案件流转、处罚与撤销、重复请求、审计、权限失效及游戏会话隔离。")


@contextmanager
def game():
    port = free_port()
    game_dir.mkdir()
    env = {**child_env, "GRANDUMI_DATA_DIR": str(game_dir), "GRANDUMI_GAME_ADMIN_SOCKET": str(game_socket),
           "GRANDUMI_NODE_ID": "admin-maintenance-fixture"}
    with (work / "game.log").open("wb") as log:
        proc = subprocess.Popen(["dotnet", str(dll.with_name("GrandUMIServer.dll")), str(port)],
                                cwd=dll.parent, env=env, stdout=log, stderr=subprocess.STDOUT)
        try:
            for _ in range(180):
                if proc.poll() is not None:
                    raise RuntimeError("隔离游戏服务提前退出，请查看 game.log")
                try:
                    if request(port, "GET", "/ready")[0] == 200:
                        break
                except OSError:
                    pass
                time.sleep(.25)
            else:
                raise RuntimeError("隔离游戏服务启动超时，请查看 game.log")
            yield port
        finally:
            proc.terminate()
            proc.wait(timeout=20)


with game() as game_port, server("connected", maintenance=True) as admin_port:
    path = "/api/work/maintenance"
    internal = "/internal/admin/maintenance"
    headers = {"Origin": "http://127.0.0.1:" + str(admin_port), "X-GrandUMI-Admin": "1"}
    change = {"enabled": True, "expectedEnabled": False, "nodeId": "admin-maintenance-fixture", "requestId": str(uuid.uuid4())}

    def invoke(method, url, payload=None, code=200, extra=None):
        status, body, cookie = request(admin_port, method, url, payload, {**headers, **(extra or {})})
        assert status == code, (method, url, status, code, body)
        return body, cookie

    assert request(game_port, "GET", internal)[0] == 404
    assert request(game_port, "POST", internal, {**change, "actor": operator})[0] == 404
    invoke("GET", path, code=401)
    invoke("POST", path, change, code=401)
    _, cookie = invoke("POST", "/api/session/login", login)
    headers["Cookie"] = cookie.split(";", 1)[0]
    invoke("POST", path, change, code=403, extra={"Origin": "https://grand-umi.com"})
    initial, _ = invoke("GET", path)
    assert initial["available"] and initial["state"]["enabled"] is False
    invoke("POST", path, {**change, "nodeId": "旧节点"}, code=409)
    assert invoke("POST", path, change)[0]["enabled"] is True
    assert request(game_port, "GET", "/ready")[1]["maintenance"] is True
    invoke("POST", path, change, code=409)
    stopped = {**change, "enabled": False, "expectedEnabled": True, "requestId": str(uuid.uuid4())}
    assert invoke("POST", path, stopped)[0]["enabled"] is False
    assert request(game_port, "GET", "/ready")[1]["maintenance"] is False
    records, _ = invoke("GET", "/api/work/audit")
    results = [r for r in records if r["operation"] == "maintenance_set"]
    assert {r["target"] for r in results} == {"enabled", "disabled"}
    assert all(r["actorAccount"] == operator and r["source"] == "admin_site" and r["result"] == "success" for r in results)

    with sqlite3.connect(game_dir / "players.db") as db:
        for account in ("sail_021", "sail_078"):
            db.execute("INSERT INTO shared_accounts VALUES(?,?,?,?,?,?)",
                       (account.upper(), account, account, now, now, now))
            db.execute("INSERT INTO shared_player_credentials VALUES(?,?,?,?)",
                       (account.upper(), encoded, now, now))
    titles = "/api/work/player-titles"
    preset = "云赛事冠军 I"
    upgraded = "云赛事冠军 II"
    grant_id = str(uuid.uuid4())
    change_id = str(uuid.uuid4())
    grant = {"account": "sail_021", "title": preset, "requestId": grant_id}
    assert request(game_port, "GET", "/internal/admin/titles?account=sail_021")[0] == 404
    assert request(admin_port, "POST", titles, grant, {k:v for k,v in headers.items() if k != "Cookie"})[0] == 401
    invoke("POST", titles, grant, code=403, extra={"Origin": "https://grand-umi.com"})
    invoke("GET", titles + "?account=unknown", code=404)
    catalog, _ = invoke("GET", titles + "?account=sail_021")
    assert preset in catalog["catalog"] and not catalog["granted"]
    invoke("POST", titles, {**grant, "title": "任意输入的称号"}, code=409)
    assert invoke("POST", titles, grant)[0]["owned"] == [preset]
    assert invoke("POST", titles, grant)[0]["owned"] == [preset]
    invoke("POST", titles, {**grant, "requestId": str(uuid.uuid4())}, code=409)
    replace = {**grant, "title": upgraded, "previousTitle": preset, "requestId": change_id}
    assert invoke("POST", titles, replace)[0]["owned"] == [upgraded]
    subprocess.run(["node", str(site / "tests" / "verify-title-notices.mjs"), str(game_port), grant_id, change_id],
                   env={**child_env, "GRANDUMI_FIXTURE_PLAYER_PASSWORD": password}, check=True)

    environment_path = "/api/work/match-environment"
    assert request(game_port, "GET", "/internal/admin/match-environment")[0] == 404
    invoke("GET", environment_path, code=401, extra={"Cookie": ""})
    environment, _ = invoke("GET", environment_path)
    assert environment["snapshot"]["revision"] == 0 and "OP15" in environment["availableSets"]
    update = {"queue": "ranked", "name": "隔离配置验证", "nodeId": environment["nodeId"],
              "expectedRevision": 0, "requestId": str(uuid.uuid4()), "allowedSets": [], "bannedCards": []}
    invoke("POST", environment_path, update, code=403, extra={"Origin": "https://grand-umi.com"})
    invoke("POST", environment_path, {**update, "allowedSets": ["UNKNOWN"]}, code=400)
    quotes_path = "/api/work/leader-intro-quotes"
    assert request(game_port, "GET", "/internal/admin/leader-intro-quotes")[0] == 404
    invoke("GET", quotes_path, code=401, extra={"Cookie": ""})
    quotes, _ = invoke("GET", quotes_path)
    assert quotes["revision"] == 0
    assert any(leader["number"] == "OP15-001" and leader["defaultQuote"] and leader["quote"] is None
               for leader in quotes["leaders"])
    quote = {"number": "OP15-001", "quote": "隔离验证台词", "nodeId": quotes["nodeId"],
             "expectedRevision": 0, "requestId": str(uuid.uuid4())}
    invoke("POST", quotes_path, quote, code=403, extra={"Origin": "https://grand-umi.com"})
    invoke("POST", quotes_path, {**quote, "number": "OP15-003"}, code=400)
    invoke("POST", quotes_path, {**quote, "quote": "第一行\n第二行"}, code=400)
    subprocess.run(["node", str(site / "tests" / "verify-match-environment.mjs"), str(game_port), str(admin_port),
                    str(site.parent / "卡牌数据" / "OP15.json")],
                   env={**child_env, "GRANDUMI_FIXTURE_PLAYER_PASSWORD": password,
                        "GRANDUMI_FIXTURE_ADMIN_COOKIE": headers["Cookie"]}, check=True)
    records, _ = invoke("GET", "/api/work/audit")
    assert sum(row["operation"] == "match_environment_publish" and row["result"] == "success" for row in records) == 3
    assert sum(row["operation"] == "leader_intro_quote_publish" and row["result"] == "success" for row in records) == 2

print("通过：Unix 套接字维护开关、TCP 拒绝、跨站拒绝、状态冲突、运行状态同步及审计。")
print("通过：目录限制、重复授予、替换及登录提醒确认。")
