// W110 离线等价验证（PRD34 3.2 / AC-04 口径 A）：Chrome Headless 以不可用代理模拟网络不可达，
// 打开交付副本 成果/06-启动包/h5/index.html（file://）。
// 为什么不用 CDP Network.emulateNetworkConditions(offline=true)：
//   本机实测（见 w103-h5-offline-cdp-check.*）Chrome 的离线模拟不拦 CORS 预检 OPTIONS，
//   file:// 页面发往 127.0.0.1:8081 的预检实际到达网关并收到 403（Origin: file:// 不在允许来源），
//   会把“断网”与“CORS 拒绝”混在一起。改用 --proxy-server 指向不可用端口并关闭 loopback 直连，
//   所有 http(s) 请求（含预检）在浏览器网络层失败，file:// 静态资源不受影响。
// 说明：仍属于自动化模拟，不是物理断网，也不是人工双击。
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const evidenceDir = path.resolve('docs/qa/prd34-3.2-offline-20261218');
const profileDir = path.resolve('.tmp/w110-h5-offline-profile');
const htmlFile = path.resolve('成果/06-启动包/h5/index.html');
const now = new Date();
const pad = (value) => String(value).padStart(2, '0');
const runStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
const resultPath = path.join(evidenceDir, 'PRD34-3.2-offline-result.json');
const earlyShotPath = path.join(evidenceDir, `PRD34-3.2-offline-${runStamp}-home.png`);
const finalShotPath = path.join(evidenceDir, `PRD34-3.2-offline-${runStamp}-error.png`);
const port = 9355;

if (!existsSync(chromePath)) {
  console.error(`Chrome 不存在：${chromePath}`);
  process.exit(1);
}
if (!existsSync(htmlFile)) {
  console.error(`H5 交付副本不存在：${htmlFile}`);
  process.exit(1);
}
const htmlBuffer = readFileSync(htmlFile);
const htmlStat = statSync(htmlFile);
const indexHtmlBytes = htmlBuffer.length;
const indexHtmlSha256 = createHash('sha256').update(htmlBuffer).digest('hex');
rmSync(profileDir, { recursive: true, force: true });
mkdirSync(profileDir, { recursive: true });
mkdirSync(path.dirname(resultPath), { recursive: true });

const chrome = spawn(chromePath, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  '--allow-file-access-from-files',
  '--proxy-server=http://127.0.0.1:9',
  '--proxy-bypass-list=<-loopback>',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profileDir}`,
  'about:blank',
], { stdio: 'ignore' });

async function waitForTargets(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {
      // Chrome 还在启动，继续等
    }
    await sleep(250);
  }
  throw new Error('等待 Chrome DevTools target 超时');
}

let exitCode = 1;
let ws = null;
try {
  const target = await waitForTargets();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const eventWaiters = [];
  /** requestId -> 请求记录（同一记录在 responseReceived/loadingFailed 补全） */
  const records = new Map();
  const consoleMessages = [];
  const exceptions = [];
  const logEntries = [];

  const ensureRecord = (requestId) => {
    if (!records.has(requestId)) {
      records.set(requestId, {
        requestId,
        url: '',
        method: '',
        type: '',
        status: null,
        statusText: null,
        failure: null,
        blockedReason: null,
        canceled: false,
        requestHeaders: null,
        initiator: null,
        requestIdHeader: null,
        responseHeaders: null,
        startedAt: null,
      });
    }
    return records.get(requestId);
  };

  const headerValue = (headers, name) => {
    if (!headers) return null;
    const wanted = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === wanted) return value;
    }
    return null;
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
    if (message.method === 'Network.requestWillBeSent') {
      const rec = ensureRecord(message.params.requestId);
      rec.url = message.params.request.url;
      rec.method = message.params.request.method;
      rec.type = message.params.type ?? '';
      rec.requestHeaders = message.params.request.headers ?? null;
      rec.initiator = message.params.initiator ?? null;
      rec.startedAt = message.params.timestamp ?? null;
      rec.requestIdHeader = headerValue(message.params.request.headers, 'x-request-id');
    } else if (message.method === 'Network.requestWillBeSentExtraInfo') {
      const rec = ensureRecord(message.params.requestId);
      rec.requestHeadersExtra = message.params.headers ?? null;
      if (!rec.requestIdHeader) {
        rec.requestIdHeader = headerValue(message.params.headers, 'x-request-id');
      }
    } else if (message.method === 'Network.responseReceived') {
      const rec = ensureRecord(message.params.requestId);
      rec.status = message.params.response.status;
      rec.statusText = message.params.response.statusText;
      rec.responseHeaders = message.params.response.headers ?? null;
      rec.mimeType = message.params.response.mimeType ?? null;
      rec.responseUrl = message.params.response.url;
    } else if (message.method === 'Network.loadingFailed') {
      const rec = ensureRecord(message.params.requestId);
      rec.failure = message.params.errorText;
      rec.blockedReason = message.params.blockedReason ?? null;
      rec.canceled = message.params.canceled ?? false;
      rec.type = message.params.type ?? rec.type;
    } else if (message.method === 'Runtime.consoleAPICalled') {
      consoleMessages.push({
        type: message.params.type,
        args: message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '),
      });
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      exceptions.push({
        text: details.text,
        description: details.exception?.description ?? null,
        className: details.exception?.className ?? null,
        url: details.url,
        lineNumber: details.lineNumber,
      });
    } else if (message.method === 'Log.entryAdded') {
      const entry = message.params.entry;
      logEntries.push({
        level: entry.level,
        source: entry.source,
        text: entry.text,
        url: entry.url ?? null,
      });
    }
    for (const waiter of [...eventWaiters]) {
      if (waiter.method === message.method) {
        eventWaiters.splice(eventWaiters.indexOf(waiter), 1);
        waiter.resolve(message.params);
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

  const evaluatePageState = async () => {
    const expression = `(() => {
      const root = document.querySelector('#app');
      const text = (root ? root.innerText : document.body.innerText) || '';
      const bodyText = text.replace(/\\s+/g, ' ').trim().slice(0, 1600);
      const dataStates = [...document.querySelectorAll('[data-state]')].map((el) => ({
        state: el.getAttribute('data-state'),
        text: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 300),
      }));
      return {
        title: document.title,
        href: location.href,
        readyState: document.readyState,
        appChildCount: root ? root.children.length : -1,
        appHtmlLength: root ? root.innerHTML.length : -1,
        bodyText,
        hasHomeBoard: !!document.querySelector('.home-board'),
        hasQuickEntries: text.includes('快捷入口'),
        hasRecommend: text.includes('为你推荐'),
        hasRedBlack: text.includes('红黑榜'),
        hasAccount: text.includes('账户') || text.includes('未登录') || text.includes('我的'),
        hasLogin: text.includes('登录'),
        hasLoginTitle: text.includes('登录'),
        hasHumanVerify: text.includes('人机验证'),
        hasRefreshButton: text.includes('换一张'),
        dataStates,
        hasNetworkErrorPanel: !!document.querySelector('.data-state__panel--error'),
        hasRetryButton: !!document.querySelector('.data-state__retry'),
        errorTextPresent: text.includes('网络连接失败') || text.includes('服务暂时不可用') || text.includes('推荐加载失败'),
        retryTextPresent: text.includes('重新加载') || text.includes('重试') || text.includes('换一张'),
        hasReturnToHint: text.includes('登录成功后将返回来路：/pages/home/index'),
        hasExactErrorPhrase: bodyText.includes('网络连接失败 请检查网络连接后重试 重新加载'),
        htmlClass: document.documentElement.className,
        bodyClass: document.body.className,
        localStorageKeys: (() => { try { return Object.keys(localStorage); } catch { return []; } })(),
      };
    })()`;
    const evaluated = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (evaluated.exceptionDetails) {
      throw new Error(`页面求值异常：${evaluated.exceptionDetails.text}`);
    }
    return evaluated.result.value;
  };

  const takeShot = async (shotPath) => {
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
  };

  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 430,
    height: 932,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      window.__w103OfflineUnhandled = [];
      const describe = (value) => {
        try {
          if (value instanceof Error) {
            return { kind: 'Error', name: value.name, message: value.message, stack: value.stack };
          }
          if (typeof value === 'object' && value !== null) {
            return { kind: 'object', keys: Object.keys(value), json: JSON.stringify(value).slice(0, 1000), string: String(value).slice(0, 1000) };
          }
          return { kind: typeof value, string: String(value).slice(0, 1000) };
        } catch (error) {
          return { kind: 'unserializable', string: String(value).slice(0, 1000) };
        }
      };
      window.addEventListener('unhandledrejection', (event) => {
        window.__w103OfflineUnhandled.push({ type: 'unhandledrejection', href: location.href, reason: describe(event.reason) });
      });
      window.addEventListener('error', (event) => {
        window.__w103OfflineUnhandled.push({ type: 'error', href: location.href, message: event.message, filename: event.filename, lineno: event.lineno, reason: describe(event.error) });
      });
    })();`,
  });
  // 网络不可达由启动参数里的不可用代理模拟；不再使用 CDP offline（它拦不住 CORS 预检）。
  const loadEvent = waitEvent('Page.loadEventFired', 20000);
  const navigation = await send('Page.navigate', { url: pathToFileURL(htmlFile).href });
  if (navigation.errorText) {
    throw new Error(`导航失败：${navigation.errorText}`);
  }
  await loadEvent.catch((error) => consoleMessages.push({ type: 'load-event', args: error.message }));
  await sleep(600);
  const earlyState = await evaluatePageState();
  await takeShot(earlyShotPath);
  await sleep(5000);
  const finalState = await evaluatePageState();
  await takeShot(finalShotPath);
  const unhandledInPage = await send('Runtime.evaluate', {
    expression: 'window.__w103OfflineUnhandled ?? []',
    returnByValue: true,
    awaitPromise: true,
  }).then((result) => result.result?.value ?? []);

  const requests = [...records.values()];
  const fileRequests = requests.filter((rec) => rec.url.startsWith('file://'));
  const httpRequests = requests.filter((rec) => /^https?:/i.test(rec.url));
  const businessRequests = httpRequests.filter((rec) => rec.url.includes('127.0.0.1:8081') || rec.url.includes('/api/'));
  const failedBusinessRequests = businessRequests.filter((rec) => rec.failure || rec.status === null);
  const staticFailures = fileRequests.filter((rec) => rec.failure || rec.status !== 200);
  const static404Requests = fileRequests.filter((rec) => rec.status === 404);
  const optionsRequests = businessRequests.filter((rec) => rec.method === 'OPTIONS');
  const failedOptions = businessRequests.filter((rec) => rec.method === 'OPTIONS' && (rec.failure || rec.status === null));
  const failedPages = businessRequests.filter((rec) => rec.method !== 'OPTIONS' && (rec.failure || rec.status === null));
  const rejectedOptions = optionsRequests.filter((rec) => rec.status !== null && rec.status >= 400);
  const blockedOptions = optionsRequests.filter(
    (rec) => Boolean(rec.blockedReason) || rec.canceled || /cors/i.test(rec.failure ?? ''),
  );
  const successfulBusinessResponses = businessRequests.filter((rec) => rec.status !== null);
  const successfulStatic = fileRequests.filter((rec) => rec.status === 200);
  const hasCaptchaAttempt = businessRequests.some((rec) => rec.url.includes('/acc/captcha'));
  const hasHomeSectionsAttempt = businessRequests.some((rec) => rec.url.includes('/acc/me'))
    && businessRequests.some((rec) => rec.url.includes('/cred/redblack'))
    && businessRequests.some((rec) => rec.url.includes('/assist/recommend'));

  const unhandledRejections = unhandledInPage.filter((entry) => entry.type === 'unhandledrejection');
  const windowErrorEvents = unhandledInPage.filter((entry) => entry.type === 'error');
  const pageUncaughtExceptionCount = exceptions.length + windowErrorEvents.length;

  const corsPattern = /Access to (?:XMLHttpRequest|fetch) at|CORS|Cross-Origin Request Blocked|Access-Control-Allow-Origin/i;
  const corsFailures = [
    ...consoleMessages
      .filter((message) => corsPattern.test(String(message.args)))
      .map((message) => ({ source: 'console', detail: message.args })),
    ...logEntries
      .filter((entry) => corsPattern.test(String(entry.text)))
      .map((entry) => ({ source: 'log', detail: entry.text })),
    ...exceptions
      .filter((exception) => corsPattern.test(`${exception.text} ${exception.description ?? ''}`))
      .map((exception) => ({ source: 'exception', detail: exception.description ?? exception.text })),
  ];

  const staticRequestUrls = fileRequests.map((rec) => rec.url);
  const businessRequestUrls = businessRequests.map((rec) => rec.url);
  const allStaticRequestUrlsAreFile = staticRequestUrls.length > 0
    && staticRequestUrls.every((url) => url.startsWith('file://'));
  const errorStateEntry = finalState.dataStates.find((entry) => entry.state === 'error');
  const errorState = {
    expectedPhrase: '网络连接失败 请检查网络连接后重试 重新加载',
    errorStateText: errorStateEntry?.text ?? '',
    exactPhrasePresent: finalState.hasExactErrorPhrase,
    errorTextPresent: Boolean(finalState.errorTextPresent),
    networkErrorPanelVisible: Boolean(finalState.hasNetworkErrorPanel),
    retryEntryVisible: Boolean(finalState.hasRetryButton || finalState.retryTextPresent),
  };
  const errorStateVisible = errorState.exactPhrasePresent || errorState.errorTextPresent || errorState.networkErrorPanelVisible;
  const errorStateAndRetryVisible = errorStateVisible && errorState.retryEntryVisible;
  const firstScreenCopyChecks = [
    { key: 'documentTitle', expected: '登录', actual: finalState.title, pass: finalState.title === '登录' },
    {
      key: 'loginTitle',
      expected: '登录',
      actual: finalState.bodyText.includes('登录'),
      pass: finalState.bodyText.includes('登录'),
    },
    {
      key: 'returnToHint',
      expected: '登录成功后将返回来路：/pages/home/index',
      actual: finalState.hasReturnToHint,
      pass: finalState.hasReturnToHint,
    },
  ];
  const preflightRejectedCount = rejectedOptions.length + blockedOptions.length;

  const checks = {
    pageLoaded: finalState.readyState === 'complete',
    appRendered: finalState.appHtmlLength > 0 && finalState.appChildCount > 0,
    firstScreenText: finalState.bodyText.length > 0,
    firstScreenKeyCopyPresent: firstScreenCopyChecks.every((entry) => entry.pass),
    staticResourcesAll200: staticFailures.length === 0 && successfulStatic.length > 0,
    staticNo404: static404Requests.length === 0,
    staticRequestUrlsAllFileProtocol: allStaticRequestUrlsAreFile,
    offlineBusinessRequestsAttempted: failedBusinessRequests.length > 0,
    offlineBusinessRequestsFailed: failedBusinessRequests.every((rec) => rec.failure || rec.status === null),
    allBusinessRequestsFailedAtNetworkLayer:
      businessRequests.length > 0 && businessRequests.every((rec) => Boolean(rec.failure)),
    noBusinessRequestReachedGateway: successfulBusinessResponses.length === 0,
    noRejectedOptions: preflightRejectedCount === 0,
    noRejectedPreflight: preflightRejectedCount === 0,
    noCorsFailures: corsFailures.length === 0,
    corsFailuresZero: corsFailures.length === 0,
    pageUncaughtExceptionZero: pageUncaughtExceptionCount === 0,
    unhandledRejectionZero: unhandledRejections.length === 0,
    noRuntimeExceptions: pageUncaughtExceptionCount === 0 && unhandledRejections.length === 0,
    homeThreeSectionsAttempted: hasHomeSectionsAttempt,
    captchaAttempted: hasCaptchaAttempt,
    errorStateVisible,
    retryEntryVisible: errorState.retryEntryVisible,
    errorStateAndRetryVisible,
  };

  const result = {
    runStamp,
    generatedAt: new Date().toISOString(),
    url: pathToFileURL(htmlFile).href,
    viewport: { width: 430, height: 932, deviceScaleFactor: 2, mobile: true },
    artifact: {
      indexHtmlPath: htmlFile,
      indexHtmlBytes,
      indexHtmlSha256,
      indexHtmlMtime: htmlStat.mtime.toISOString(),
    },
    offlineMode:
      'Simulated network unavailability: Chrome --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=<-loopback>; all http(s) requests (including CORS preflights) fail at the network layer, file:// static assets load normally. Not physical network disconnect, not a manual double-click.',
    cdpOffline: false,
    offline: true,
    note:
      'Fresh Chrome profile with no session: opening the delivered index.html copy with unreachable network still lands on the app; home guard redirects to login because there is no session. All static assets are local file:// and expected 200; business requests are http://127.0.0.1:8081 and expected to fail at the network layer.',
    builtHtml: htmlFile,
    requestCounts: {
      total: requests.length,
      file: fileRequests.length,
      staticTotal: fileRequests.length,
      static200: successfulStatic.length,
      static404: static404Requests.length,
      staticFailures: staticFailures.length,
      http: httpRequests.length,
      business: businessRequests.length,
      options: optionsRequests.length,
      failedBusiness: failedBusinessRequests.length,
      failedOptions: failedOptions.length,
      failedPages: failedPages.length,
      rejectedOptions: rejectedOptions.length,
      blockedOptions: blockedOptions.length,
      successfulBusinessResponses: successfulBusinessResponses.length,
      corsFailures: corsFailures.length,
      runtimeExceptions: exceptions.length,
      windowErrorEvents: windowErrorEvents.length,
      pageUncaughtExceptionCount,
      unhandledRejectionCount: unhandledRejections.length,
    },
    staticRequestUrls,
    businessRequestUrls,
    allStaticRequestUrlsAreFile,
    staticRequests: fileRequests.map((rec) => ({
      url: rec.url,
      method: rec.method,
      status: rec.status,
      failure: rec.failure,
    })),
    requests,
    failedBusinessRequests,
    failedOptions,
    failedPages,
    staticFailures,
    static404Requests,
    rejectedOptions,
    blockedOptions,
    corsFailures,
    earlyState,
    finalState,
    unhandledInPage,
    unhandledRejections,
    windowErrorEvents,
    consoleMessages,
    exceptions,
    logEntries,
    errorState,
    firstScreenCopyChecks,
    checks,
    screenshots: {
      home: earlyShotPath,
      error: finalShotPath,
    },
  };
  writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n');

  console.log('OFFLINE_CHECK_RESULT=' + JSON.stringify({
    checks,
    artifact: result.artifact,
    viewport: result.viewport,
    hrefEarly: earlyState.href,
    hrefFinal: finalState.href,
    requestCounts: result.requestCounts,
    errorState,
    firstScreenCopyChecks,
    staticRequestUrls,
    businessRequestUrls,
    allStaticRequestUrlsAreFile,
    finalBodyText: finalState.bodyText,
    dataStates: finalState.dataStates,
    screenshots: result.screenshots,
  }, null, 2));
  console.log('FAILED_BUSINESS_REQUESTS=' + JSON.stringify(failedBusinessRequests.map((rec) => ({
    method: rec.method,
    url: rec.url,
    status: rec.status,
    failure: rec.failure,
    blockedReason: rec.blockedReason,
    canceled: rec.canceled,
  })), null, 2));
  console.log('STATIC_REQUESTS=' + JSON.stringify(fileRequests.map((rec) => ({
    url: rec.url,
    status: rec.status,
    failure: rec.failure,
  })), null, 2));
  console.log('CORS_FAILURES=' + JSON.stringify(corsFailures));
  console.log('UNHANDLED_IN_PAGE=' + JSON.stringify(unhandledInPage));
  console.log('EXCEPTIONS=' + JSON.stringify(exceptions));
  console.log('RESULT_PATH=' + resultPath);
  const failedChecks = Object.entries(checks).filter(([, value]) => !value).map(([name]) => name);
  console.log('FAILED_CHECKS=' + JSON.stringify(failedChecks));
  exitCode = failedChecks.length === 0 ? 0 : 2;
} catch (error) {
  console.error(`校验脚本错误：${error.stack || error.message}`);
  exitCode = 1;
} finally {
  if (ws && ws.readyState === 1) {
    try { ws.close(); } catch { /* 忽略关闭异常 */ }
  }
  if (chrome.pid) {
    spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { encoding: 'utf8' });
  }
  await sleep(800);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* 清理失败不影响结论 */ }
  process.exit(exitCode);
}
