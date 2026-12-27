#!/usr/bin/env python3
"""M1 推荐读路径配额压测（tasks 6.2）。

口径：
- 单账号经真实网关连续请求 `/api/v1/assist/recommend` 300 次，按 1.05s/次 均匀发送，
  持续约 315 秒（≥5 分钟），平均 57 次/分钟，低于 60 次/分钟/账号上限，期望 429 为 0。
- 同一账号随后在 1 分钟内连续请求 `/api/v1/assist/chat` 11 次，前 10 次应放行，
  第 11 次应由 AI 档（10 次/60 秒）返回 429+2004。
- 下游用本地 Python HTTP 桩（不写数据库、不发外网），仅用于让网关完成路由转发。
- 网关以 `gateway.store=memory` 启动，JWT 使用本地压测夹具密钥（非真实密钥）。

脚本会校验结果并把原始请求记录写入 Markdown 报告；任一口径不满足时退出码非 0。
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import http.client
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections import Counter
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

JWT_SECRET_ENV = "GATEWAY_JWT_SECRET"
FIXTURE_JWT_SECRET = "m1-quota-load-fixture-secret-not-production"


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class DownstreamStub:
    """下游 ASSIST 桩：记录命中次数（用于证明 429 请求没有到达下游）。"""

    def __init__(self) -> None:
        self.hits: Counter[str] = Counter()
        self.hits_lock = threading.Lock()
        stub = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler 约定
                length = int(self.headers.get("Content-Length", "0") or 0)
                if length:
                    self.rfile.read(length)
                path = urllib.parse.urlparse(self.path).path
                with stub.hits_lock:
                    stub.hits[path] += 1
                body = b'{"code":0,"data":{"ok":true,"stub":"m1-quota-load"}}'
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, fmt: str, *args) -> None:
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def start(self) -> None:
        self.thread.start()

    def stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()


def b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def issue_jwt(account: str, secret: str, ttl_seconds: int = 900) -> str:
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": account,
        "role": "CONSUMER",
        "jti": "m1-quota-" + str(uuid.uuid4()),
        "mfa": False,
        "iat": now,
        "exp": now + ttl_seconds,
    }
    signing_input = (
        b64url(json.dumps(header, separators=(",", ":")).encode("utf-8"))
        + "."
        + b64url(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    )
    signature = hmac.new(secret.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256).digest()
    return signing_input + "." + b64url(signature)


def wait_ready(gateway_port: int, process: subprocess.Popen, log_path: Path, timeout: float = 90.0) -> None:
    deadline = time.time() + timeout
    last_error = None
    while time.time() < deadline:
        if process.poll() is not None:
            raise RuntimeError(
                f"网关进程提前退出，exit={process.returncode}。日志尾部：\n{tail_text(log_path)}"
            )
        try:
            with socket.create_connection(("127.0.0.1", gateway_port), timeout=0.5):
                pass
            text = log_path.read_text(encoding="utf-8", errors="replace") if log_path.exists() else ""
            if "Started GatewayApplication" in text:
                return
        except OSError as exc:
            last_error = exc
        time.sleep(0.3)
    raise RuntimeError(f"网关在 {timeout:.0f}s 内未就绪（{last_error}）。日志尾部：\n{tail_text(log_path)}")


def tail_text(path: Path, lines: int = 30) -> str:
    try:
        content = path.read_text(encoding="utf-8", errors="replace").splitlines()
        return "\n".join(content[-lines:])
    except OSError:
        return "(日志不可读)"


def post_json(
    port: int,
    path: str,
    token: str,
    ip: str,
    timeout: float = 10.0,
) -> dict:
    """返回单次请求的原始观测（状态码、响应 code、耗时）；异常也记录，不伪造结果。"""
    start = time.perf_counter()
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=b"{}",
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
            "X-Forwarded-For": ip,
        },
    )
    status = None
    code = None
    body_text = ""
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status = response.status
            body_text = response.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        status = exc.code
        body_text = exc.read().decode("utf-8", errors="replace")
    except Exception as exc:  # noqa: BLE001 - 原始错误必须记录进报告
        return {
            "status": None,
            "code": None,
            "elapsed_ms": round((time.perf_counter() - start) * 1000, 2),
            "error": f"{type(exc).__name__}: {exc}",
            "raw_body": body_text[:300],
        }
    try:
        parsed = json.loads(body_text)
        code = parsed.get("code") if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        code = None
    return {
        "status": status,
        "code": code,
        "elapsed_ms": round((time.perf_counter() - start) * 1000, 2),
        "raw_body": body_text[:300],
    }


def is_ok(record: dict) -> bool:
    return record.get("status") == 200 and record.get("code") == 0


def utc_iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, tz=timezone.utc).isoformat(timespec="milliseconds")


def build_report(
    args: argparse.Namespace,
    gateway_port: int,
    stub_port: int,
    launch_command: str,
    recommend: list[dict],
    chat: list[dict],
    gateway_log_lines: list[str],
    stub_hits: dict[str, int],
) -> tuple[str, bool]:
    rec_429 = sum(1 for r in recommend if r.get("status") == 429)
    rec_statuses = Counter(str(r.get("status")) for r in recommend)
    rec_codes = Counter(str(r.get("code")) for r in recommend)
    rec_errors = [r for r in recommend if r.get("error")]
    chat_statuses = Counter(str(r.get("status")) for r in chat)
    chat_codes = Counter(str(r.get("code")) for r in chat)
    chat_11th = chat[10] if len(chat) >= 11 else None

    first_ts = recommend[0]["epoch"] if recommend else 0.0
    last_ts = recommend[-1]["epoch"] if recommend else 0.0
    span = last_ts - first_ts if recommend else 0.0

    # 按首请求起算 60 秒桶，便于与固定窗口配额对照
    buckets: dict[int, list[dict]] = {}
    for record in recommend:
        bucket = int((record["epoch"] - first_ts) // 60) if recommend else 0
        buckets.setdefault(bucket, []).append(record)

    passed = (
        len(recommend) == args.recommend_count
        and rec_429 == 0
        and all(is_ok(r) for r in recommend)
        and not rec_errors
        and span >= 300.0
        and len(chat) == args.ai_count
        and all(is_ok(r) for r in chat[:10])
        and chat[10].get("status") == 429
        and chat[10].get("code") == 2004
        and stub_hits.get("/assist/recommend", 0) == len(recommend)
        and stub_hits.get("/assist/chat", 0) == 10
    )

    buf: list[str] = []
    buf.append("# M1 推荐读路径配额压测记录（2026-12-17）")
    buf.append("")
    buf.append("任务：`openspec/changes/add-personalized-recommendation/tasks.md` 6.2（真实网关旁路压测）。")
    buf.append("")
    buf.append("## 结论")
    buf.append("")
    if passed:
        buf.append(f"- 单账号连续推荐请求 **{len(recommend)} 次**，推荐路径 **429 计数 = {rec_429}**（全部 HTTP 200 / 响应 code 0）。")
        buf.append(f"- 请求时间窗：{utc_iso(first_ts)} → {utc_iso(last_ts)}（UTC），跨度 **{span:.2f} 秒**（≥300 秒，平均 {len(recommend) / (span / 60):.2f} 次/分钟）。")
        buf.append("- 同一账号 1 分钟内 AI 对话第 11 次：**HTTP 429 / code 2004**；前 10 次均 HTTP 200 / code 0。")
        buf.append("- 结果**符合口径**：推荐档 60 次/分钟/账号下 300 次无 429，AI 档 10 次/分钟语义未变。")
    else:
        buf.append("- **未满足压测口径**，请查看下方原始计数与错误记录。")
        buf.append(f"- 推荐请求数={len(recommend)}，429={rec_429}，跨度={span:.2f}s；AI 状态={dict(chat_statuses)}。")
    buf.append("")
    buf.append("## 启动与依赖口径")
    buf.append("")
    buf.append(f"- 网关监听：`127.0.0.1:{gateway_port}`（本地进程，运行期间临时启动）。")
    buf.append(f"- 启动命令：`{launch_command}`")
    buf.append("- 启动环境：`GATEWAY_STORE=MEMORY`；`GATEWAY_ASSIST_URI=http://127.0.0.1:%d`；JWT 使用**本地压测夹具密钥**（不入库、非生产密钥，报告不输出密钥值）。" % stub_port)
    buf.append(f"- 下游依赖：本地 Python `ThreadingHTTPServer` 桩 `127.0.0.1:{stub_port}`，只接收 `/assist/recommend` 与 `/assist/chat` 并返回 200 `{{\"code\":0}}`；不写数据库、不发外网。")
    buf.append("- 限流口径：`gateway.rate-limit.recommend={capacity:60, window-seconds:60}`（每账号），`gateway.rate-limit.ai={capacity:10, window-seconds:60}`（每账号，保持既有语义）；`gateway.rate-limit.ip={capacity:200, window-seconds:1}`。")
    buf.append("- 同一账号（JWT `sub`）`%s`，固定来源 `X-Forwarded-For: %s`，每次请求使用同一 Bearer JWT。" % (args.account, args.ip))
    buf.append("- 发送节奏：`/api/v1/assist/recommend` 每次间隔 %.2f 秒，连续 %d 次；随后同一账号连续发送 `/api/v1/assist/chat` %d 次。" % (args.interval_seconds, len(recommend), len(chat)))
    buf.append("")
    buf.append("## 推荐读路径原始计数")
    buf.append("")
    buf.append(f"- 请求总数：{len(recommend)}")
    buf.append(f"- HTTP 状态分布：{dict(sorted(rec_statuses.items()))}")
    buf.append(f"- 响应 code 分布：{dict(sorted(rec_codes.items()))}")
    buf.append(f"- 429 计数：**{rec_429}**")
    buf.append(f"- 请求异常数：{len(rec_errors)}")
    buf.append(f"- 时间窗（UTC）：{utc_iso(first_ts)} → {utc_iso(last_ts)}")
    buf.append(f"- 时间窗跨度：{span:.2f} 秒")
    if recommend:
        buf.append(f"- 平均速率：{len(recommend) / (span / 60):.2f} 次/分钟")
    buf.append(f"- 下游桩命中：`/assist/recommend`={stub_hits.get('/assist/recommend', 0)} 次")
    buf.append("")
    buf.append("### 60 秒分桶（从首请求起算，仅作对照；网关固定窗口在首个请求建立）")
    buf.append("")
    buf.append("| 桶 | 秒区间 | 请求数 | 429 |")
    buf.append("|---|---|---:|---:|")
    for index in sorted(buckets):
        records = buckets[index]
        buf.append(
            f"| {index + 1} | {index * 60}–{(index + 1) * 60} | {len(records)} | "
            f"{sum(1 for r in records if r.get('status') == 429)} |"
        )
    buf.append("")
    buf.append("## AI 档 11 次（同一账号、1 分钟内）")
    buf.append("")
    buf.append(f"- 请求数：{len(chat)}")
    buf.append(f"- HTTP 状态分布：{dict(sorted(chat_statuses.items()))}")
    buf.append(f"- 响应 code 分布：{dict(sorted(chat_codes.items()))}")
    if chat_11th is not None:
        buf.append(f"- 第 11 次：HTTP **{chat_11th.get('status')}** / code **{chat_11th.get('code')}**，耗时 {chat_11th.get('elapsed_ms')} ms。")
    buf.append(f"- 下游桩命中：`/assist/chat`={stub_hits.get('/assist/chat', 0)} 次（前 10 次到达下游，第 11 次被网关限流短路）。")
    buf.append("")
    buf.append("| 次序 | UTC 时间 | 耗时(ms) | HTTP | code | 原始响应摘要 |")
    buf.append("|---:|---|---:|---:|---:|---|")
    for index, record in enumerate(chat, start=1):
        body = (record.get("raw_body") or record.get("error") or "").replace("|", "\\|").replace("\n", " ")
        buf.append(
            f"| {index} | {utc_iso(record['epoch'])} | {record.get('elapsed_ms')} | "
            f"{record.get('status')} | {record.get('code')} | {body[:160]} |"
        )
    buf.append("")
    buf.append("## 网关侧拒绝日志（原样摘录）")
    buf.append("")
    if gateway_log_lines:
        buf.append("```text")
        buf.extend(gateway_log_lines)
        buf.append("```")
        buf.append("")
        buf.append("说明：日志行中的 `tier=ai` 与 `uri=/api/v1/assist/chat` 表明第 11 次 AI 请求由 AI 档拒绝；推荐请求未出现拒绝日志。")
    else:
        buf.append("(未从网关日志中匹配到拒绝行)")
    buf.append("")
    buf.append("## 原始请求记录：300 次推荐请求")
    buf.append("")
    buf.append("| # | UTC 时间 | 相对首请求(秒) | 耗时(ms) | HTTP | code | 错误/响应摘要 |")
    buf.append("|---:|---|---:|---:|---:|---:|---|")
    for index, record in enumerate(recommend, start=1):
        rel = record["epoch"] - first_ts if recommend else 0.0
        body = (record.get("raw_body") or record.get("error") or "").replace("|", "\\|").replace("\n", " ")
        buf.append(
            f"| {index} | {utc_iso(record['epoch'])} | {rel:.3f} | {record.get('elapsed_ms')} | "
            f"{record.get('status')} | {record.get('code')} | {body[:160]} |"
        )
    buf.append("")
    return "\n".join(buf) + "\n", passed


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", required=True, help="Markdown 报告输出路径")
    parser.add_argument("--account", default="m1-quota-u1")
    parser.add_argument("--ip", default="10.77.0.1")
    parser.add_argument("--recommend-count", type=int, default=300)
    parser.add_argument("--interval-seconds", type=float, default=1.05)
    parser.add_argument("--ai-count", type=int, default=11)
    parser.add_argument("--gateway-port", type=int, default=0, help="0=自动选择空闲端口")
    parser.add_argument("--jar", default=None, help="可执行网关 jar；不传时用 mvn spring-boot:run 从当前工作区启动")
    parser.add_argument("--log-file", default=None, help="网关启动日志文件（默认临时文件）")
    parser.add_argument(
        "--startup-timeout",
        type=float,
        default=120.0,
        help="等待网关启动的秒数",
    )
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parents[3]
    gateway_port = args.gateway_port or free_port()
    stub = DownstreamStub()
    stub.start()
    log_path = Path(args.log_file) if args.log_file else Path(tempfile.mkstemp(prefix="gateway-m1-quota-", suffix=".log")[1])
    log_path.parent.mkdir(parents=True, exist_ok=True)
    log_file = open(log_path, "wb")

    if args.jar:
        jar = Path(args.jar).resolve()
        cmd = ["java", "-jar", str(jar), f"--server.port={gateway_port}"]
        launch_command = f"java -jar {jar.name} --server.port={gateway_port}"
    else:
        mvn = shutil.which("mvn.cmd") or shutil.which("mvn") or "mvn"
        cmd = [
            mvn,
            "-q",
            "-pl",
            "services/gateway",
            "spring-boot:run",
            f"-Dspring-boot.run.arguments=--server.port={gateway_port}",
        ]
        launch_command = (
            "mvn -q -pl services/gateway spring-boot:run "
            f"-Dspring-boot.run.arguments=--server.port={gateway_port}"
        )

    env = os.environ.copy()
    env["GATEWAY_STORE"] = "MEMORY"
    env["GATEWAY_ASSIST_URI"] = f"http://127.0.0.1:{stub.port}"
    env[JWT_SECRET_ENV] = FIXTURE_JWT_SECRET
    # 让 Java 日志统一 UTF-8，避免 Windows 控制台编码影响证据摘录
    env["JAVA_TOOL_OPTIONS"] = "-Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8"

    process = None
    try:
        print(f"[load] stub=http://127.0.0.1:{stub.port} gateway_port={gateway_port}")
        process = subprocess.Popen(
            cmd,
            cwd=str(repo_root),
            env=env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
        )
        wait_ready(gateway_port, process, log_path, timeout=args.startup_timeout)
        print("[load] gateway ready")
        print(f"[load] 发送 {args.recommend_count} 次推荐请求，间隔 {args.interval_seconds}s（约 {args.recommend_count * args.interval_seconds:.1f}s）")
        token = issue_jwt(args.account, FIXTURE_JWT_SECRET, ttl_seconds=900)

        recommend: list[dict] = []
        schedule_start = time.monotonic()
        for index in range(args.recommend_count):
            target = schedule_start + index * args.interval_seconds
            delay = target - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            epoch = time.time()
            result = post_json(gateway_port, "/api/v1/assist/recommend", token, args.ip)
            result["epoch"] = epoch
            recommend.append(result)

        print(f"[load] 推荐请求完成：{len(recommend)} 次，429={sum(1 for r in recommend if r.get('status') == 429)}")
        print(f"[load] 发送 {args.ai_count} 次 AI 对话请求（1 分钟内）")
        chat: list[dict] = []
        for _ in range(args.ai_count):
            epoch = time.time()
            result = post_json(gateway_port, "/api/v1/assist/chat", token, args.ip)
            result["epoch"] = epoch
            chat.append(result)

        # 给日志落盘一点时间
        time.sleep(0.5)
        log_text = log_path.read_text(encoding="utf-8", errors="replace")
        gateway_log_lines = [
            line
            for line in log_text.splitlines()
            if "网关级限流拒绝" in line or ("tier=ai" in line and "uri=/api/v1/assist/chat" in line)
        ]
        with stub.hits_lock:
            stub_hits = dict(stub.hits)

        report, passed = build_report(
            args,
            gateway_port,
            stub.port,
            launch_command,
            recommend,
            chat,
            gateway_log_lines,
            stub_hits,
        )
        report_path = Path(args.report)
        if not report_path.is_absolute():
            report_path = repo_root / report_path
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(report, encoding="utf-8")

        print(f"[load] 报告已写入 {report_path}")
        print(
            "[load] 汇总：recommend=%d 429=%d span=%.2fs ai=%s"
            % (
                len(recommend),
                sum(1 for r in recommend if r.get("status") == 429),
                (recommend[-1]["epoch"] - recommend[0]["epoch"]) if recommend else 0.0,
                dict(Counter(str(r.get("status")) for r in chat)),
            )
        )
        if not passed:
            print("[load] 校验失败：压测口径未全部满足", file=sys.stderr)
            return 1
        print("[load] 校验通过")
        return 0
    finally:
        log_file.close()
        if process is not None:
            taskkill = shutil.which("taskkill")
            if taskkill:
                subprocess.run(
                    [taskkill, "/F", "/T", "/PID", str(process.pid)],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=False,
                )
            try:
                process.wait(timeout=10)
            except Exception:  # noqa: BLE001
                process.kill()
        stub.stop()


if __name__ == "__main__":
    sys.exit(main())
