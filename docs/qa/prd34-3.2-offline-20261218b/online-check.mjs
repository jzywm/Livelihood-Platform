// W113 在线不回退验证：本地静态站（127.0.0.1:5173）托管交付副本 成果/06-启动包/h5，
// Chrome 默认安全策略经 http 打开，网关 8081 为原有服务。
// 重点：首屏可达、8081 请求数/OPTIONS/CORS 与 W106 3.3 结论不冲突。
// 脚本不手写 fetch、不 mock 接口；仅由页面自身代码发请求。
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const evidenceDir = path.resolve('docs/qa/prd34-3.2-offline-20261218b');
const rootDir = path.resolve('成果/06-启动包/h5');
const indexPath = path.join(rootDir, 'index.html');
const resultPath = path.join(evidenceDir, 'PRD34-3.2-online-result.json');
const baseUrl = 'http://127.0.0.1:5173/';
const port = 9363;

if (!existsSync(indexPath)) {
  console.error(`缺少交付产物：${indexPath}`);
  process.exit(1);
}
mkdirSync(evidenceDir, { recursive: true });

const htmlBuffer = readFileSync(indexPath);
const indexHtmlSha256 = createHash('sha256').update(htmlBuffer).digest('hex');
const htmlBytes = htmlBuffer.length;

const staticRequestsLog = [];
const staticServer = http.createServer((req, res) => {
  const url = new URL(req.url || '/', baseUrl);
  const pathname = decodeURIComponent(url.pathname);
  const requestedUrl = pathname + url.search;
  let target = null;
  let status = 200;
  if (pathname === '/favicon.ico') {
    // 浏览器自动请求 favicon，本产物不含 favicon；返回 204 避免把浏览器默认请求误计为产物静态资源 404。
    status = 204;
  } else if (pathname === '/' || pathname === '/index.html') {
    target = indexPath;
  } else if (path.extname(pathname)) {
    status = 404;
  } else {
    target = indexPath;
  }
  staticRequestsLog.push({ method: req.method, url: requestedUrl, status, servedFile: target ? path.relative(rootDir, target).split(path.sep).join('/') : null });
  if (status === 204) {
    res.writeHead(204);
    res.end();
    return;
  }
  if (status !== 200 || !target) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  createReadStream(target).pipe(res);
});

await new Promise((resolve, reject) => {
  staticServer.once('error', reject);
  staticServer.listen(5173, '127.0.0.1', resolve);
});

const chrome = spawn(chromePath, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  `--remote-debugging-port=${port}`,
  'about:blank',
], { stdio: 'ignore' });

async function waitForTarget(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch { /* Chrome 启动中 */ }
    await sleep(250);
  }
  throw new Error('等待 Chrome DevTools target 超时');
}

let exitCode = 1;
let ws = null;
try {
  const target = await waitForTarget();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const eventWaiters = [];
  const requests = new Map();
  const requestOrder = [];
  const consoleMessages = [];
  const exceptions = [];
  const logEntries = [];
  let currentPhase = 'home';

  const headerValue = (headers, name) => {
    if (!headers) return null;
    const wanted = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === wanted) return value;
    }
    return null;
  };

  const initiatorTopFrameUrl = (rec) => {
    if (rec.initiator?.url) return rec.initiator.url;
    const frame = rec.initiator?.stack?.callFrames?.[0];
    return frame?.url ?? '';
  };

  const ensureRec = (requestId) => {
    let rec = requests.get(requestId);
    if (!rec) {
      rec = { requestId, phase: currentPhase };
      requests.set(requestId, rec);
      requestOrder.push(requestId);
    }
    return rec;
  };

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const waiter = pending.get(message.id);
      if (waiter) {
        pending.delete(message.id);
        if (message.error) waiter.reject(new Error(`${message.error.message} (${message.error.code})`));
        else waiter.resolve(message.result);
      }
      return;
    }
    const { method, params } = message;
    if (method === 'Network.requestWillBeSent') {
      const rec = ensureRec(params.requestId);
      rec.phase = currentPhase;
      rec.url = params.request.url;
      rec.method = params.request.method;
      rec.type = params.type;
      rec.requestHeaders = params.request.headers || {};
      rec.initiator = params.initiator
        ? {
            type: params.initiator.type,
            url: params.initiator.url,
            stack: params.initiator.stack
              ? {
                  callFrames: params.initiator.stack.callFrames.map((frame) => ({
                    functionName: frame.functionName,
                    url: frame.url,
                    lineNumber: frame.lineNumber,
                    columnNumber: frame.columnNumber,
                  })),
                }
              : null,
          }
        : null;
    } else if (method === 'Network.requestWillBeSentExtraInfo') {
      const rec = ensureRec(params.requestId);
      rec.extraRequestHeaders = params.headers || {};
    } else if (method === 'Network.responseReceived') {
      const rec = ensureRec(params.requestId);
      rec.status = params.response.status;
      rec.statusText = params.response.statusText;
      rec.responseHeaders = params.response.headers || {};
      rec.mimeType = params.response.mimeType;
    } else if (method === 'Network.responseReceivedExtraInfo') {
      const rec = ensureRec(params.requestId);
      rec.extraResponseHeaders = params.headers || {};
    } else if (method === 'Network.loadingFailed') {
      const rec = ensureRec(params.requestId);
      rec.loadingFailed = params.errorText;
      rec.blockedReason = params.blockedReason || null;
      rec.corsErrorStatus = params.corsErrorStatus || null;
      rec.canceled = params.canceled === true;
    } else if (method === 'Runtime.consoleAPICalled') {
      consoleMessages.push({
        phase: currentPhase,
        type: params.type,
        args: params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '),
      });
    } else if (method === 'Runtime.exceptionThrown') {
      const details = params.exceptionDetails;
      exceptions.push({
        phase: currentPhase,
        text: details.text,
        description: details.exception?.description ?? null,
        className: details.exception?.className ?? null,
        url: details.url,
        lineNumber: details.lineNumber,
      });
    } else if (method === 'Log.entryAdded') {
      logEntries.push({
        phase: currentPhase,
        level: params.entry.level,
        source: params.entry.source,
        text: params.entry.text,
        url: params.entry.url ?? null,
      });
    }
    for (const waiter of [...eventWaiters]) {
      if (waiter.method === method) {
        eventWaiters.splice(eventWaiters.indexOf(waiter), 1);
        waiter.resolve(params);
      }
    }
  });

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  function waitEvent(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const waiter = { method, resolve };
      eventWaiters.push(waiter);
      const timer = setTimeout(() => {
        const index = eventWaiters.indexOf(waiter);
        if (index !== -1) eventWaiters.splice(index, 1);
        reject(new Error(`等待事件超时：${method}`));
      }, timeoutMs);
      const originalResolve = waiter.resolve;
      waiter.resolve = (value) => {
        clearTimeout(timer);
        originalResolve(value);
      };
    });
  }

  const phaseRecs = (phase) =>
    requestOrder.map((id) => requests.get(id)).filter((rec) => rec && rec.phase === phase);

  const waitForUrls = async (phase, substrings, timeoutMs = 15000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const recs = phaseRecs(phase);
      const allDone = substrings.every((needle) =>
        recs.some((rec) => rec.url.includes(needle) && (rec.status != null || rec.loadingFailed)),
      );
      if (allDone) return true;
      await sleep(250);
    }
    return false;
  };

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(`页面求值异常：${result.exceptionDetails.text}`);
    }
    return result.result.value;
  };

  await send('Network.enable');
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      try { localStorage.clear(); } catch {}
      try { sessionStorage.clear(); } catch {}
      window.__w113OnlineUnhandled = [];
      const describe = (value) => {
        try {
          if (value instanceof Error) {
            return { kind: 'Error', name: value.name, message: value.message, stack: value.stack };
          }
          return { kind: typeof value, string: String(value).slice(0, 1000) };
        } catch (error) {
          return { kind: 'unserializable', string: String(value).slice(0, 1000) };
        }
      };
      window.addEventListener('unhandledrejection', (event) => {
        window.__w113OnlineUnhandled.push({ type: 'unhandledrejection', href: location.href, reason: describe(event.reason) });
      });
      window.addEventListener('error', (event) => {
        window.__w113OnlineUnhandled.push({ type: 'error', href: location.href, message: event.message, filename: event.filename, lineno: event.lineno, reason: describe(event.error) });
      });
    })();`,
  });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 430,
    height: 932,
    deviceScaleFactor: 2,
    mobile: true,
  });

  // ---------- Phase 1: 首页 ----------
  currentPhase = 'home';
  const homeLoad = waitEvent('Page.loadEventFired', 20000);
  const homeNav = await send('Page.navigate', { url: baseUrl });
  if (homeNav.errorText) throw new Error(`首页导航失败：${homeNav.errorText}`);
  await homeLoad.catch(() => {});
  const homeDone = await waitForUrls('home', ['/api/v1/acc/me', '/api/v1/cred/redblack', '/api/v1/assist/recommend'], 15000);
  await sleep(1500);
  const homeState = await evaluate(`(() => {
    const root = document.querySelector('#app');
    const text = root ? root.innerText : document.body.innerText;
    return {
      href: location.href,
      title: document.title,
      origin: location.origin,
      readyState: document.readyState,
      navigatorOnLine: navigator.onLine,
      appChildCount: root ? root.children.length : -1,
      appHtmlLength: root ? root.innerHTML.length : -1,
      hasHomeBoard: !!document.querySelector('.home-board'),
      bodyText: text.replace(/\\s+/g, ' ').trim().slice(0, 2500),
    };
  })()`);

  // ---------- Phase 2: 登录页（页面自身 onLoad 请求 /acc/captcha） ----------
  currentPhase = 'login';
  const loginNav = await send('Page.navigate', { url: `${baseUrl}#/pages/login/index` });
  if (loginNav.errorText) throw new Error(`登录页导航失败：${loginNav.errorText}`);
  await sleep(1500);
  const loginDone = await waitForUrls('login', ['/api/v1/acc/captcha'], 15000);
  await sleep(2000);
  const loginState = await evaluate(`(() => {
    const root = document.querySelector('#app');
    const text = root ? root.innerText : document.body.innerText;
    return {
      href: location.href,
      title: document.title,
      origin: location.origin,
      readyState: document.readyState,
      navigatorOnLine: navigator.onLine,
      hasLoginTitle: text.includes('登录'),
      hasHumanVerify: text.includes('人机验证'),
      hasRefreshButton: text.includes('换一张'),
      appChildCount: root ? root.children.length : -1,
      appHtmlLength: root ? root.innerHTML.length : -1,
      bodyText: text.replace(/\\s+/g, ' ').trim().slice(0, 2500),
    };
  })()`);
  const unhandledInPage = await evaluate('window.__w113OnlineUnhandled ?? []');

  const records = requestOrder.map((id) => requests.get(id)).filter(Boolean);
  const businessRequests = records.filter((rec) =>
    /^http:\/\/127\.0\.0\.1:8081\/api\/v1\//.test(rec.url || ''),
  );
  const optionsRequests = records.filter((rec) => rec.method === 'OPTIONS');
  const rejectedOptions = optionsRequests.filter(
    (rec) => rec.status == null || rec.status >= 400 || rec.loadingFailed,
  );
  const corsFailures = records.filter(
    (rec) => rec.corsErrorStatus || /CORS|CORB|Cross-Origin/i.test(rec.loadingFailed || '') || rec.blockedReason,
  );
  const externalRequests = records.filter((rec) => {
    const url = rec.url || '';
    // 本地静态站与本地网关（8081）属于本场景，不算外部请求。
    if (url.startsWith(baseUrl) || url.startsWith('http://127.0.0.1:8081/')) return false;
    if (url.startsWith('data:')) return false;
    return /^https?:/i.test(url) || url.startsWith('//');
  });
  const networkErrors = records.filter((rec) => rec.loadingFailed && !/ERR_ABORTED/.test(rec.loadingFailed));
  const homeBusiness = businessRequests.filter((rec) => rec.phase === 'home');
  const loginBusiness = businessRequests.filter((rec) => rec.phase === 'login');
  const captcha200 = businessRequests.filter(
    (rec) => rec.url.includes('/api/v1/acc/captcha') && rec.status === 200,
  );
  const nonPreflightBusiness = businessRequests.filter((rec) => rec.method !== 'OPTIONS');
  const static404 = staticRequestsLog.filter((rec) => rec.status === 404);

  const checks = {
    homeDocumentServed: staticRequestsLog.some((rec) => rec.url === '/' && rec.status === 200),
    staticServerNo404: static404.length === 0,
    homeFirstScreenReachable: homeState.readyState === 'complete' && homeState.appChildCount > 0 && homeState.bodyText.length > 0,
    loginFirstScreenReachable: loginState.readyState === 'complete' && loginState.hasLoginTitle,
    homeEmittedBusinessRequests: homeBusiness.length > 0,
    loginEmittedCaptcha: loginBusiness.some((rec) => rec.url.includes('/api/v1/acc/captcha')),
    captcha200: captcha200.length > 0,
    homeThreeSectionsAttempted: homeDone,
    loginCaptchaCompleted: loginDone,
    noCorsFailures: corsFailures.length === 0,
    noRejectedOptions: rejectedOptions.length === 0,
    noRuntimeExceptions: exceptions.length === 0,
    noUnhandledInPage: unhandledInPage.length === 0,
    noExternalRequests: externalRequests.length === 0,
  };

  const result = {
    generatedAt: new Date().toISOString(),
    url: baseUrl,
    artifact: {
      servedRoot: rootDir,
      indexHtmlPath: indexPath,
      indexHtmlBytes: htmlBytes,
      indexHtmlSha256,
      staticServerLog: staticRequestsLog,
    },
    browser: {
      binary: chromePath,
      defaultSecurityPolicy: true,
      args: [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        `--remote-debugging-port=${port}`,
        'about:blank',
      ],
      forbiddenArgsPresent: [],
    },
    gateway: 'http://127.0.0.1:8081',
    corsAllowedOrigin: 'http://127.0.0.1:5173',
    storageReset: 'localStorage/sessionStorage cleared by CDP before app scripts run.',
    homeState,
    loginState,
    checks,
    requestSummary: records.map((rec) => ({
      phase: rec.phase,
      method: rec.method,
      status: rec.status ?? null,
      type: rec.type,
      url: rec.url,
      origin: rec.extraRequestHeaders?.Origin ?? rec.requestHeaders?.Origin ?? null,
      acao: headerValue(rec.responseHeaders, 'access-control-allow-origin')
        ?? headerValue(rec.extraResponseHeaders, 'access-control-allow-origin'),
      acac: headerValue(rec.responseHeaders, 'access-control-allow-credentials')
        ?? headerValue(rec.extraResponseHeaders, 'access-control-allow-credentials'),
      loadingFailed: rec.loadingFailed ?? null,
      corsErrorStatus: rec.corsErrorStatus ?? null,
      blockedReason: rec.blockedReason ?? null,
      initiatorType: rec.initiator?.type ?? null,
      initiatorUrl: initiatorTopFrameUrl(rec) || null,
    })),
    businessRequests,
    optionsRequests,
    rejectedOptions,
    corsFailures,
    networkErrors,
    externalRequests,
    consoleMessages,
    exceptions,
    unhandledInPage,
    logEntries,
    requestCounts: {
      total: records.length,
      business: businessRequests.length,
      nonPreflightBusiness: nonPreflightBusiness.length,
      options: optionsRequests.length,
      rejectedOptions: rejectedOptions.length,
      corsFailures: corsFailures.length,
      externalRequests: externalRequests.length,
      runtimeExceptions: exceptions.length,
      unhandledRejectionCount: unhandledInPage.filter((entry) => entry.type === 'unhandledrejection').length,
    },
  };
  writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n');

  console.log(`HOME_DONE=${homeDone} LOGIN_DONE=${loginDone}`);
  console.log(`BUSINESS_REQUESTS=${businessRequests.length} NON_PREFLIGHT=${nonPreflightBusiness.length} OPTIONS=${optionsRequests.length} REJECTED_OPTIONS=${rejectedOptions.length} CORS_FAILURES=${corsFailures.length}`);
  console.log('CHECKS=' + JSON.stringify(checks));
  console.log('REQUEST_COUNTS=' + JSON.stringify(result.requestCounts));
  for (const rec of businessRequests) {
    console.log([
      rec.phase,
      rec.method,
      rec.status ?? 'NO_RESPONSE',
      rec.url,
      'origin=' + (rec.extraRequestHeaders?.Origin ?? rec.requestHeaders?.Origin ?? ''),
      'acao=' + (headerValue(rec.responseHeaders, 'access-control-allow-origin') ?? ''),
      'initiator=' + (rec.initiator?.type ?? '') + '@' + (initiatorTopFrameUrl(rec) || ''),
      'fail=' + (rec.loadingFailed ?? ''),
    ].join(' | '));
  }
  console.log('UNHANDLED_IN_PAGE=' + JSON.stringify(unhandledInPage));
  console.log('EXCEPTIONS=' + JSON.stringify(exceptions));
  console.log('STATIC_SERVER_LOG=' + JSON.stringify(staticRequestsLog));
  console.log('HOME_BODY=' + JSON.stringify(homeState.bodyText));
  console.log('LOGIN_BODY=' + JSON.stringify(loginState.bodyText));
  console.log(`RESULT_PATH=${resultPath}`);
  exitCode = Object.values(checks).every(Boolean) ? 0 : 2;
} catch (error) {
  console.error(`检查脚本错误：${error.stack || error.message}`);
  exitCode = 1;
} finally {
  if (ws && ws.readyState === 1) {
    try { ws.close(); } catch { /* ignore */ }
  }
  if (chrome.pid) {
    spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { encoding: 'utf8' });
  }
  await sleep(800);
  await new Promise((resolve) => staticServer.close(resolve));
  process.exit(exitCode);
}
