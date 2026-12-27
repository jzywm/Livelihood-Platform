#!/usr/bin/env node
/**
 * PRD 34 tasks 7.x 本地替身（实名 / 支付 / LLM / OSS）。
 *
 * 口径：四个替身均为本机 Node HTTP 进程，固定 1~5ms 随机延迟，仅用于压测采集
 * 「替身自身响应时间」；不调用任何外部网络、不伪造业务数据、不替代真实第三方。
 * 用法：node perf/scripts/stub-server.mjs <realname|pay|llm|oss> <port>
 */
import http from 'node:http';
import process from 'node:process';

const kind = process.argv[2];
const port = Number(process.argv[3]);
const STUBS = new Set(['realname', 'pay', 'llm', 'oss']);

if (!STUBS.has(kind) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('用法：node perf/scripts/stub-server.mjs <realname|pay|llm|oss> <port>');
  process.exit(1);
}

/** 固定 1~5ms 延迟（含 1、5 两端），模拟第三方稳定耗时；不使用外部随机源。 */
function delayMs() {
  return 1 + Math.floor(Math.random() * 5);
}

function respond(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const path = url.pathname;
  setTimeout(() => {
    if (path === `/${kind}/health`) {
      respond(res, 200, { code: 0, message: 'ok', data: { stub: kind, status: 'up' } });
      return;
    }
    if (kind === 'realname' && path === '/realname/verify') {
      respond(res, 200, { code: 0, message: 'ok', data: { verified: true } });
      return;
    }
    if (kind === 'pay' && path === '/pay/create') {
      respond(res, 200, { code: 0, message: 'ok', data: { orderId: 'stub-pay-order', status: 'SUCCESS' } });
      return;
    }
    if (kind === 'llm' && path === '/llm/chat') {
      respond(res, 200, { code: 0, message: 'ok', data: { content: 'stub-llm-response' } });
      return;
    }
    if (kind === 'oss' && path === '/oss/put') {
      respond(res, 200, { code: 0, message: 'ok', data: { objectUrl: 'http://127.0.0.1/stub/oss/object' } });
      return;
    }
    respond(res, 404, { code: 404, message: 'not found', data: null });
  }, delayMs());
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[stub] ${kind} listening on 127.0.0.1:${port}`);
});
