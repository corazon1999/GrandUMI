"""卡牌内容准备、在线激活及回退。默认测试服，正式服显式选择活动槽。"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
from urllib.request import urlopen
from uuid import uuid4

ROOT = Path("/data/grandumi-test/CardContent")
ARCHIVES = Path("/var/lib/grandumi-test-replay-artifacts")
PUBLISH = Path("/opt/grandumi-test/服务端WebSocket/publish")
DOTNET = "/opt/dotnet/dotnet"
PORT = 8081


def configure_production():
    global ROOT, ARCHIVES, PUBLISH, PORT
    slot = Path("/var/lib/grandumi-ha/active-slot").read_text().strip()
    if slot not in {"a", "b"}:
        raise ValueError("正式服活动槽无效")
    ROOT = Path("/data/grandumi/CardContent")
    ARCHIVES = ROOT / "archives"
    PUBLISH = Path(f"/opt/grandumi/slots/{slot}/backend").resolve(strict=True)
    PORT = 8080 if slot == "a" else 8082
    if version().get("nodeId") != "hk-production-" + slot:
        raise ValueError("正式服运行节点与活动槽不一致")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def version():
    with urlopen(f"http://127.0.0.1:{PORT}/version", timeout=5) as response:
        return json.load(response)


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def immutable(path, data):
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError("不可变文件存在内容冲突 " + path.name)
        return
    tmp = path.with_name("." + uuid4().hex)
    try:
        tmp.write_bytes(data)
        tmp.chmod(0o644)
        os.link(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def ensure_parent_archive(current):
    artifact = current["artifactId"]
    if not re.fullmatch(r"grandumi-runtime-[a-f0-9]{64}", artifact):
        raise ValueError("基础归档标识无效")
    if (ARCHIVES / artifact / "payload/rules").is_dir():
        return
    if current["activeRuleset"] != "builtin-" + current["commit"]:
        raise ValueError("当前热更归档缺失，请先恢复该版本的归档")
    result = subprocess.check_output([DOTNET, str(PUBLISH / "GrandUMIServer.dll"), "--replay-artifact", "capture",
        "--publish-root", str(PUBLISH), "--rules-root", str(ROOT.parent / "Rulesets"),
        "--archive-root", str(ARCHIVES), "--engine-commit", current["commit"]], text=True)
    marker, actual, manifest, _ = result.splitlines()[-1].split("\t")
    if marker != "REPLAY_ARTIFACT" or actual != artifact or Path(manifest).parent != ARCHIVES / artifact:
        raise ValueError("基线归档与运行中的引擎不一致")
    subprocess.run([DOTNET, str(PUBLISH / "GrandUMIServer.dll"), "--replay-artifact", "verify",
        "--archive", manifest, "--dotnet", DOTNET], check=True)


def prepare(package):
    current = version()
    meta = json.loads((package / "package.json").read_bytes())
    if meta["schema"] not in {1, 2} or current["commit"] != meta["engine"] or current["contentRelease"] != meta["expected"]:
        raise ValueError("包的基础内容或引擎已改变")
    if meta["schema"] == 2 and current.get("cardCatalogSchema") != 1:
        raise ValueError("当前节点尚未安装支持卡牌资料热更的引擎")
    card = meta["card"]
    if not re.fullmatch(r"[A-Z0-9]+-\d{3}", card):
        raise ValueError("卡号无效")
    files = {}
    for name, expected in meta["files"].items():
        if name not in {"metadata.json", "card.json", "effect.dll", "thumb.webp", "display.webp", "original.webp", "192.avif", "256.avif", "384.avif"}:
            raise ValueError("包中有不支持的文件")
        data = (package / name).read_bytes()
        if digest(data) != expected:
            raise ValueError("文件摘要不一致 " + name)
        files[name] = data
    artifact, art = current["artifactId"], current["artManifest"]
    if files.keys() & {"card.json", "effect.dll", "metadata.json"}:
        ensure_parent_archive(current)
        if "card.json" in files and set(json.loads(files["card.json"])) != {card}:
            raise ValueError("规则包须恰好包含指定卡号")
        if "metadata.json" in files and json.loads(files["metadata.json"]).get("number") != card:
            raise ValueError("单卡资料与目标卡号不一致")
        rule_files = {name: digest(data) for name, data in files.items() if name in {"card.json", "effect.dll", "metadata.json"}}
        rule_id = "rule-" + digest(encode([meta["schema"], current["activeRuleset"], card, meta["description"], rule_files]))[:32]
        with tempfile.TemporaryDirectory(prefix=".rules-", dir=ROOT) as staging:
            rules = Path(staging) / "rules"
            shutil.copytree(ARCHIVES / artifact / "payload/rules", rules)
            patch = rules / rule_id
            patch.mkdir()
            manifest = dict(id=rule_id, baseRulesetId=current["activeRuleset"], description=meta["description"], changedCards=[card], singleCard=card)
            if meta["schema"] == 2 and files.keys() & {"effect.dll", "card.json"}:
                manifest["replaceEffect"] = True
            if "metadata.json" in files:
                (patch / "metadata.json").write_bytes(files["metadata.json"])
                manifest["metadataFile"] = "metadata.json"
            if "card.json" in files:
                (patch / "definitions").mkdir()
                (patch / "definitions/card.json").write_bytes(files["card.json"])
                manifest["definitionsDirectory"] = "definitions"
            if "effect.dll" in files:
                (patch / "effect.dll").write_bytes(files["effect.dll"])
                manifest["assemblies"] = ["effect.dll"]
            (patch / "manifest.json").write_bytes(encode(manifest))
            (rules / "active-ruleset").write_text(rule_id + "\n")
            cmd = [DOTNET, str(PUBLISH / "GrandUMIServer.dll"), "--replay-artifact"]
            capture = subprocess.check_output(cmd + ["capture", "--publish-root", str(PUBLISH), "--rules-root", str(rules),
                "--archive-root", str(ARCHIVES), "--engine-commit", current["commit"]], text=True)
            marker, artifact, archive, _ = capture.splitlines()[-1].split("\t")
            if marker != "REPLAY_ARTIFACT" or Path(archive).parent != ARCHIVES / artifact:
                raise ValueError("归档返回的路径无效")
            identity = json.loads(Path(archive).read_bytes())["runtimeIdentity"]
            if identity["rulesVersion"] != rule_id:
                raise ValueError("新规则未成功装载")
            subprocess.run(cmd + ["verify", "--archive", archive, "--dotnet", DOTNET], check=True)
    if meta.get("art"):
        images = {} if art == "builtin" else json.loads((ROOT / "public" / (art + ".json")).read_bytes())
        variants = meta["variants"]
        for kind, target in variants.items():
            ext = ".avif" if kind in {"192", "256", "384"} else ".webp"
            data = files[kind + ext]
            if target != digest(data) + ext:
                raise ValueError("卡图文件摘要无效")
            immutable(ROOT / "public" / target, data)
        images[meta["art"]] = variants
        data = encode(images)
        art = digest(data)
        immutable(ROOT / "public" / (art + ".json"), data)
    release = encode(dict(schema=1, artifactId=artifact, art=art, changedCards=[card], description=meta["description"]))
    release_id = "cc-" + digest(release)
    immutable(ROOT / "releases" / (release_id + ".json"), release)
    print(release_id)


def activate(target, expected):
    request = ROOT / "control" / uuid4().hex
    temporary = request.with_suffix(".next")
    temporary.write_bytes(encode(dict(id=target, expected=expected)))
    temporary.chmod(0o644)
    temporary.rename(request.with_suffix(".request"))
    receipt = request.with_suffix(".result")
    for _ in range(300):
        if receipt.exists():
            result = json.loads(receipt.read_bytes())
            if not result["ok"]:
                raise ValueError(result["detail"])
            if version()["contentRelease"] != target:
                raise ValueError("活动版本已被其他操作更新")
            print(target)
            return
        time.sleep(0.5)
    raise TimeoutError("等待切换回执超时，请核对活动版本和操作回执 " + request.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--environment", choices=["test", "production"], default="test", help="目标环境，默认测试服")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("prepare").add_argument("package", type=Path)
    switch = commands.add_parser("activate")
    switch.add_argument("target")
    switch.add_argument("expected")
    args = parser.parse_args()
    lock_file = "/var/lib/grandumi-ha/switch.lock" if args.environment == "production" else "/run/lock/grandumi-test-deploy.lock"
    with open(lock_file, "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.environment == "production":
            configure_production()
        if args.command == "prepare":
            prepare(args.package)
        else:
            activate(args.target, args.expected)
