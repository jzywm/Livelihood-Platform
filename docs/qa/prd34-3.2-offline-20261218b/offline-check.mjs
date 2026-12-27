// W113 离线等价验证（PRD34 3.2 / AC-04）：Chrome 默认安全策略下打开交付副本 file:///.../h5/index.html。
//
// 与上一轮（W110）的区别：
// 1. 不传 --allow-file-access-from-files、--disable-web-security、--user-data-dir；
//    仅保留 headless/viewport 运行参数、不可用代理（模拟断网）与 CDP 必需的 remote-debugging-port。
// 2. 统计 CorsDisabledScheme；静态子资源若已全部内联则 staticTotal=0，并单独记录顶层 index.html 文档请求。
// 3. 在应用脚本执行前通过 CDP 清空 localStorage/sessionStorage，等价于全新浏览器会话。
//
// 说明：仍属于自动化等价验证，不是物理断网，也不是人工双击。
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const evidenceDir = path.resolve('docs/qa/prd34-3.2-offline-20261218b');
const htmlFile = path.resolve('成果/06-启动包/h5/index.html');
const now = new Date();
const pad = (value) => String(value).padStart(2, '0');
const runStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
const resultPath = path.join(evidenceDir, 'PRD34-3.2-offline-result.json');
const shotPath = path.join(evidenceDir, `PRD34-3.2-offline-${runStamp}-first-screen-login.png`);
const port = 9355;
const pageUrl = pathToFileURL(htmlFile).href;

const chromeArgs = [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  '--proxy-server=http://127.0.0.1:9',
  '--proxy-bypass-list=<-loopback>',
  `--remote-debugging-port=${port}`,
  'about:blank',
];
const chromeCommandLine = `${chromePath} ${chromeArgs.join(' ')}`;

const chromeVersionResult = spawnSync(chromePath, ['--version'], { encoding: 'utf8' });
const chromeVersion = `${chromeVersionResult.stdout || ''}${chromeVersionResult.stderr || ''}`.trim();

const htmlBuffer = readFileSync(htmlFile);
const htmlStat = statSync(htmlFile);
const htmlText = htmlBuffer.toString('utf8');
const indexHtmlBytes = htmlBuffer.length;
const indexHtmlSha256 = createHash('sha256').update(htmlBuffer).digest('hex');
const htmlAudit = {
  bytes: indexHtmlBytes,
  sha256: indexHtmlSha256,
  mtime: htmlStat.mtime.toISOString(),
  containsTypeModule: /\btype="module"/.test(htmlText),
  containsCrossorigin: /\bcrossorigin\b/.test(htmlText),
  externalScriptSrc: [...htmlText.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]),
  externalStylesheetHref: [
    ...htmlText.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g),
  ].map((m) => /\bhref="([^"]+)"/.exec(m[0])?.[1] ?? null),
  inlineScriptCount: (htmlText.match(/<script>/g) || []).length,
  inlineStyleCount: (htmlText.match(/<style>/g) || []).length,
  assetPathMentions: (htmlText.match(/assets\//g) || []).length,
};

mkdirSync(evidenceDir, { recursive: true });

const chrome = spawn(chromePath, chromeArgs, { stdio: 'ignore' });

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
        corsErrorStatus: null,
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
      rec.corsErrorStatus = message.params.corsErrorStatus ?? null;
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
      try { localStorage.clear(); } catch {}
      try { sessionStorage.clear(); } catch {}
      window.__w113OfflineUnhandled = [];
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
        window.__w113OfflineUnhandled.push({ type: 'unhandledrejection', href: location.href, reason: describe(event.reason) });
      });
      window.addEventListener('error', (event) => {
        window.__w113OfflineUnhandled.push({ type: 'error', href: location.href, message: event.message, filename: event.filename, lineno: event.lineno, reason: describe(event.error) });
      });
    })();`,
  });
  // 网络不可达由启动参数里的不可用代理模拟；不使用 CDP offline（它拦不住 CORS 预检）。
  const loadEvent = waitEvent('Page.loadEventFired', 20000);
  const navigation = await send('Page.navigate', { url: pageUrl });
  if (navigation.errorText) {
    throw new Error(`导航失败：${navigation.errorText}`);
  }
  await loadEvent.catch((error) => consoleMessages.push({ type: 'load-event', args: error.message }));
  // 等待应用挂载（最多 10 秒），再保留 5 秒观察延迟请求。
  let earlyState = await evaluatePageState();
  const mountDeadline = Date.now() + 10000;
  while (Date.now() < mountDeadline && !(earlyState.appHtmlLength > 0 && earlyState.appChildCount > 0)) {
    await sleep(250);
    earlyState = await evaluatePageState();
  }
  await sleep(5000);
  const finalState = await evaluatePageState();
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
  const unhandledInPage = await send('Runtime.evaluate', {
    expression: 'window.__w113OfflineUnhandled ?? []',
    returnByValue: true,
    awaitPromise: true,
  }).then((result) => result.result?.value ?? []);

  const requests = [...records.values()];
  const fileRequests = requests.filter((rec) => rec.url.startsWith('file://'));
  const httpRequests = requests.filter((rec) => /^https?:/i.test(rec.url));
  const documentRequests = fileRequests.filter((rec) => rec.type === 'Document' || rec.url === pageUrl);
  // 顶层 index.html 文档请求单列；staticRequests 只统计 file:// 下的外部静态子资源。
  const staticRequests = fileRequests.filter((rec) => !documentRequests.includes(rec));
  const businessRequests = httpRequests.filter((rec) => rec.url.includes('127.0.0.1:8081') || rec.url.includes('/api/'));
  const externalHttpRequests = httpRequests.filter((rec) => !businessRequests.includes(rec));
  const failedBusinessRequests = businessRequests.filter((rec) => rec.failure || rec.status === null);
  const staticFailures = staticRequests.filter((rec) => rec.failure || rec.status !== 200);
  const static404Requests = staticRequests.filter((rec) => rec.status === 404);
  const optionsRequests = businessRequests.filter((rec) => rec.method === 'OPTIONS');
  const failedOptions = businessRequests.filter((rec) => rec.method === 'OPTIONS' && (rec.failure || rec.status === null));
  const failedPages = businessRequests.filter((rec) => rec.method !== 'OPTIONS' && (rec.failure || rec.status === null));
  const rejectedOptions = optionsRequests.filter((rec) => rec.status !== null && rec.status >= 400);
  const blockedOptions = optionsRequests.filter(
    (rec) => Boolean(rec.blockedReason) || rec.canceled || /cors/i.test(rec.failure ?? ''),
  );
  const successfulBusinessResponses = businessRequests.filter((rec) => rec.status !== null);
  const successfulStatic = staticRequests.filter((rec) => rec.status === 200);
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

  const corsDisabledNetwork = requests
    .filter((rec) => rec.corsErrorStatus && /CorsDisabledScheme/i.test(String(rec.corsErrorStatus.corsError ?? '')))
    .map((rec) => ({
      source: 'network',
      url: rec.url,
      errorText: rec.failure,
      corsErrorStatus: rec.corsErrorStatus,
    }));
  const corsDisabledText = [
    ...consoleMessages
      .filter((message) => /CorsDisabledScheme|Cross origin requests are only supported/i.test(String(message.args)))
      .map((message) => ({ source: 'console', detail: message.args })),
    ...logEntries
      .filter((entry) => /CorsDisabledScheme|Cross origin requests are only supported/i.test(String(entry.text)))
      .map((entry) => ({ source: 'log', detail: entry.text })),
    ...exceptions
      .filter((exception) => /CorsDisabledScheme|Cross origin requests are only supported/i.test(`${exception.text} ${exception.description ?? ''}`))
      .map((exception) => ({ source: 'exception', detail: exception.description ?? exception.text })),
  ];
  const corsDisabledSchemeEvents = [...corsDisabledNetwork, ...corsDisabledText];
  const corsDisabledSchemeCount = corsDisabledSchemeEvents.length;

  const staticRequestUrls = staticRequests.map((rec) => rec.url);
  const documentRequestUrls = documentRequests.map((rec) => rec.url);
  const businessRequestUrls = businessRequests.map((rec) => rec.url);
  const allStaticRequestUrlsAreFile = staticRequestUrls.every((url) => url.startsWith('file://'));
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
    documentLoaded: documentRequests.length > 0 && documentRequests.every((rec) => !rec.failure && rec.status === 200),
    staticResourcesAll200: staticFailures.length === 0,
    staticNo404: static404Requests.length === 0,
    staticRequestUrlsAllFileProtocol: allStaticRequestUrlsAreFile,
    staticResourcesAllInlined: staticRequests.length === 0 && htmlAudit.externalScriptSrc.length === 0 && htmlAudit.externalStylesheetHref.length === 0,
    offlineBusinessRequestsAttempted: failedBusinessRequests.length > 0,
    offlineBusinessRequestsFailed: failedBusinessRequests.every((rec) => rec.failure || rec.status === null),
    allBusinessRequestsFailedAtNetworkLayer:
      businessRequests.length > 0 && businessRequests.every((rec) => Boolean(rec.failure)),
    noBusinessRequestReachedGateway: successfulBusinessResponses.length === 0,
    noRejectedOptions: preflightRejectedCount === 0,
    noRejectedPreflight: preflightRejectedCount === 0,
    noCorsFailures: corsFailures.length === 0,
    corsFailuresZero: corsFailures.length === 0,
    noCorsDisabledScheme: corsDisabledSchemeCount === 0,
    noExternalHttpRequests: externalHttpRequests.length === 0,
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
    url: pageUrl,
    viewport: { width: 430, height: 932, deviceScaleFactor: 2, mobile: true },
    browser: {
      binary: chromePath,
      version: chromeVersion,
      chromeArgs,
      chromeCommandLine,
      defaultSecurityPolicy: true,
      forbiddenArgsPresent: chromeArgs.filter((arg) =>
        /allow-file-access-from-files|disable-web-security|user-data-dir/i.test(arg),
      ),
    },
    artifact: {
      indexHtmlPath: htmlFile,
      indexHtmlBytes,
      indexHtmlSha256,
      indexHtmlMtime: htmlStat.mtime.toISOString(),
      audit: htmlAudit,
    },
    offlineMode:
      'Simulated network unavailability: Chrome --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=<-loopback>; all http(s) requests (including CORS preflights) fail at the network layer. No file:// subresource requests because JS/CSS are inlined into index.html. Not physical network disconnect, not a manual double-click.',
    storageReset:
      'localStorage/sessionStorage cleared by CDP on each new document before app scripts run, to emulate a fresh browser session without --user-data-dir.',
    cdpOffline: false,
    offline: true,
    note:
      'Chrome runs with default security policy (no --allow-file-access-from-files, no --disable-web-security, no --user-data-dir). The delivered single-file index.html is opened via file:// with unreachable proxy; home guard redirects to login due to empty session; business API requests are expected to fail at the network layer.',
    builtHtml: htmlFile,
    requestCounts: {
      total: requests.length,
      file: fileRequests.length,
      document: documentRequests.length,
      staticTotal: staticRequests.length,
      static200: successfulStatic.length,
      static404: static404Requests.length,
      staticFailures: staticFailures.length,
      http: httpRequests.length,
      business: businessRequests.length,
      externalHttp: externalHttpRequests.length,
      options: optionsRequests.length,
      failedBusiness: failedBusinessRequests.length,
      failedOptions: failedOptions.length,
      failedPages: failedPages.length,
      rejectedOptions: rejectedOptions.length,
      blockedOptions: blockedOptions.length,
      successfulBusinessResponses: successfulBusinessResponses.length,
      corsFailures: corsFailures.length,
      corsDisabledScheme: corsDisabledSchemeCount,
      runtimeExceptions: exceptions.length,
      windowErrorEvents: windowErrorEvents.length,
      pageUncaughtExceptionCount,
      unhandledRejectionCount: unhandledRejections.length,
    },
    staticRequestUrls,
    documentRequestUrls,
    businessRequestUrls,
    allStaticRequestUrlsAreFile,
    staticRequests: staticRequests.map((rec) => ({
      url: rec.url,
      method: rec.method,
      status: rec.status,
      failure: rec.failure,
    })),
    documentRequests: documentRequests.map((rec) => ({
      url: rec.url,
      method: rec.method,
      status: rec.status,
      failure: rec.failure,
      type: rec.type,
    })),
    requests,
    externalHttpRequests,
    failedBusinessRequests,
    failedOptions,
    failedPages,
    staticFailures,
    static404Requests,
    rejectedOptions,
    blockedOptions,
    corsFailures,
    corsDisabledSchemeEvents,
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
      firstScreenLogin: shotPath,
    },
  };
  writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n');

  console.log('CHROME_ARGS=' + JSON.stringify(chromeArgs));
  console.log('CHROME_COMMAND_LINE=' + chromeCommandLine);
  console.log('OFFLINE_CHECK_RESULT=' + JSON.stringify({
    checks,
    artifact: result.artifact,
    browser: result.browser,
    viewport: result.viewport,
    hrefEarly: earlyState.href,
    hrefFinal: finalState.href,
    requestCounts: result.requestCounts,
    errorState,
    firstScreenCopyChecks,
    staticRequestUrls,
    documentRequestUrls,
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
  console.log('STATIC_REQUESTS=' + JSON.stringify(staticRequests.map((rec) => ({
    url: rec.url,
    status: rec.status,
    failure: rec.failure,
  })), null, 2));
  console.log('DOCUMENT_REQUESTS=' + JSON.stringify(documentRequests.map((rec) => ({
    url: rec.url,
    status: rec.status,
    failure: rec.failure,
    type: rec.type,
  })), null, 2));
  console.log('CORS_FAILURES=' + JSON.stringify(corsFailures));
  console.log('CORS_DISABLED_SCHEME=' + JSON.stringify(corsDisabledSchemeEvents));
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
  process.exit(exitCode);
}
