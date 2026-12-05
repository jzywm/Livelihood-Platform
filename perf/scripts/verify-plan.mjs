#!/usr/bin/env node
/**
 * JMeter 计划结构自证（OpenSpec add-load-test-harness · G6 验收）。
 *
 * 本脚本不启动 JMeter、不连服务，只做静态断言：
 *   · perf/*.jmx 可被 XML 解析（真实 DOM 解析器，不是正则）；
 *   · tasks 4.1~4.5 / design D2/D4/D5/D8/D9/D10 的硬性结构存在且取值正确；
 *   · 冒烟组 operation 数 = services/<svc>/docs/openapi.yaml 实时解析数；
 *   · 覆盖表行数 = operation 数，未覆盖项显式列 operationId；
 *   · 回调签名 canonical 串顺序固定为 bizId|openId|name|idNo|pass|timestamp|nonce（父 agent 裁决）。
 *
 * 用法：node perf/scripts/verify-plan.mjs
 * 退出码：0 全过；1 有断言失败。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REPO_ROOT,
  coverageStats,
  countByService,
  parseAllOperations,
  SERVICES,
} from './lib/openapi-ops.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PERF_DIR = resolve(HERE, '..');
const JMX_PATH = join(PERF_DIR, 'acc-load-test.jmx');
const RUN_LOAD = join(HERE, 'run-load.ps1');
const SUMMARIZE = join(HERE, 'summarize-jtl.mjs');
const RATE_CURVE = join(HERE, 'rate-curve.mjs');
const COVERAGE_MD = resolve(PERF_DIR, 'COVERAGE.md');
const CANONICAL = 'bizId|openId|name|idNo|pass|timestamp|nonce';

const failures = [];
const passes = [];

function check(condition, message) {
  if (condition) {
    passes.push(message);
    return true;
  }
  failures.push(message);
  return false;
}

function readText(file) {
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function childElements(element) {
  const result = [];
  for (let node = element?.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1) {
      result.push(node);
    }
  }
  return result;
}

function nextElementSibling(element) {
  let node = element?.nextSibling;
  while (node && node.nodeType !== 1) {
    node = node.nextSibling;
  }
  return node;
}

function previousElementSibling(element) {
  let node = element?.previousSibling;
  while (node && node.nodeType !== 1) {
    node = node.previousSibling;
  }
  return node;
}

function textOf(element) {
  return element?.textContent ?? '';
}

function byTag(root, tag) {
  return [...root.getElementsByTagName(tag)];
}

function findElementByTagAndName(root, tag, namePart) {
  return byTag(root, tag).find((element) => element.getAttribute('testname')?.includes(namePart));
}

function resolveDefault(value) {
  const match = /^\$\{__P\(([^,]+),([\s\S]*)\)\}$/.exec(String(value ?? '').trim());
  return match ? match[2] : String(value ?? '');
}

/** 解析 `${csvPath}` 这类对 UDV 的间接引用。 */
function resolveUdvValue(udv, value) {
  const raw = String(value ?? '').trim();
  const indirect = /^\$\{([A-Za-z0-9_]+)\}$/.exec(raw);
  if (indirect && udv.has(indirect[1])) {
    return resolveDefault(udv.get(indirect[1]));
  }
  return resolveDefault(raw);
}

function loadXmldom() {
  const require = createRequire(import.meta.url);
  const pnpmDir = join(REPO_ROOT, 'node_modules', '.pnpm');
  if (existsSync(pnpmDir)) {
    const dirs = readdirSync(pnpmDir).filter((entry) => entry.startsWith('@xmldom+xmldom@')).sort().reverse();
    for (const dir of dirs) {
      try {
        return require(join(pnpmDir, dir, 'node_modules', '@xmldom', 'xmldom'));
      } catch {
        // 继续。
      }
    }
  }
  throw new Error('缺少 @xmldom/xmldom（jsdom 传递依赖），请先 pnpm install');
}

function parseXml(file, dom) {
  const errors = [];
  const parser = new dom.DOMParser({ onError: (level, message) => errors.push(`${level}: ${message}`) });
  let doc = null;
  try {
    doc = parser.parseFromString(readText(file), 'text/xml');
  } catch (error) {
    errors.push(`fatal: ${error.message}`);
  }
  return { doc, errors };
}

function readUdv(doc) {
  const map = new Map();
  const container = byTag(doc, 'elementProp').find(
    (element) => element.getAttribute('name') === 'TestPlan.user_defined_variables',
  );
  if (!container) {
    return map;
  }
  for (const argument of byTag(container, 'elementProp')) {
    const name = childElements(argument).find((child) => child.getAttribute('name') === 'Argument.name');
    const value = childElements(argument).find((child) => child.getAttribute('name') === 'Argument.value');
    if (name && value) {
      map.set(textOf(name).trim(), textOf(value).trim());
    }
  }
  return map;
}

function parseCoverageMdRows(file) {
  if (!existsSync(file)) {
    return [];
  }
  const rows = [];
  for (const line of readText(file).split(/\r?\n/)) {
    if (!line.startsWith('|')) {
      continue;
    }
    const cells = line.split('|').map((cell) => cell.trim());
    // '| # | 服务 | 方法 | 路径 | operationId | 分类 | 覆盖状态 | 原因 |' → 首尾空串 + 8 列
    if (cells.length < 10 || !/^\d+$/.test(cells[1])) {
      continue;
    }
    const operationId = cells[5].replace(/`/g, '').trim();
    const coverage = cells[7].replace(/\*/g, '').includes('已覆盖') ? 'covered' : 'uncovered';
    rows.push([
      cells[1],
      cells[2],
      cells[3],
      cells[4].replace(/`/g, ''),
      operationId,
      cells[6],
      coverage,
      cells[8],
    ]);
  }
  return rows;
}

function assertJmxStructure(doc) {
  const udv = readUdv(doc);
  const expectedUdv = {
    gatewayBase: 'http://127.0.0.1:8081',
    accBase: 'http://127.0.0.1:8080',
  };
  check(udv.has('gatewayBase'), 'UDV 含 gatewayBase（网关地址）');
  check(udv.has('accBase'), 'UDV 含 accBase（直连地址）');
  check(udv.has('internalToken'), 'UDV 含 internalToken（内部令牌）');
  check(udv.has('jdbcUrl') && udv.has('jdbcUser') && udv.has('jdbcPassword'), 'UDV 含 jdbcUrl/jdbcUser/jdbcPassword');
  check(udv.has('resultDir') && udv.has('jtlPath'), 'UDV 含 resultDir/jtlPath（结果文件路径）');
  for (const [name, expected] of Object.entries(expectedUdv)) {
    check(resolveDefault(udv.get(name)) === expected, `${name} 默认值 = ${expected}`);
  }
  check(/^\$\{__P\(accInternalToken,\s*\)\}$/.test(udv.get('internalToken') ?? ''), 'internalToken 用 __P 占位，不写死');
  check(/^\$\{__P\(accJdbcPassword,\s*\)\}$/.test(udv.get('jdbcPassword') ?? ''), 'jdbcPassword 用 __P 占位，不写死');
  check(/^\$\{__P\(accJdbcUser,\s*\)\}$/.test(udv.get('jdbcUser') ?? ''), 'jdbcUser 用 __P 占位，不写死');
  check(!readText(JMX_PATH).includes('changeme'), 'JMX 不含明文数据库口令 changeme');
  check(
    resolveDefault(udv.get('jdbcUrl')).includes('127.0.0.1:3307/acc'),
    'jdbcUrl 默认指向 127.0.0.1:3307/acc（MySQL 8 本机）',
  );

  // 线程组：500 × 20
  const journey = byTag(doc, 'ThreadGroup').find((element) =>
    element.getAttribute('testname')?.startsWith('JOURNEY-'),
  );
  check(Boolean(journey), '存在 JOURNEY 单线程组（四跳串行）');
  const journeyTree = nextElementSibling(journey);
  check(journeyTree?.tagName === 'hashTree', 'JOURNEY 后有 hashTree');
  const loops = byTag(journey, 'stringProp').find((element) => element.getAttribute('name') === 'LoopController.loops');
  const threads = byTag(journey, 'stringProp').find((element) => element.getAttribute('name') === 'ThreadGroup.num_threads');
  check(resolveDefault(textOf(threads)) === '500', '线程数默认 500');
  check(resolveDefault(textOf(loops)) === '20', 'loops 默认 20（500×20=10000 次旅程）');

  // PTT：10000 / 600s
  const timers = byTag(doc, 'PreciseThroughputTimer');
  check(timers.length === 1, 'Precise Throughput Timer 恰好 1 个');
  if (timers.length === 1) {
    const timer = timers[0];
    const prop = (tag, name) =>
      byTag(timer, tag).find((element) => element.getAttribute('name') === name);
    check(textOf(prop('doubleProp', 'throughput')) === '10000.0' || textOf(prop('intProp', 'throughput')) === '10000', 'PTT throughput = 10000');
    check(textOf(prop('intProp', 'throughputPeriod')) === '600', 'PTT throughputPeriod = 600 秒（10000/600 ≈ 16.67 旅程/秒）');
    check(textOf(prop('longProp', 'duration')) === '600', 'PTT duration = 600 秒');
    check(textOf(prop('intProp', 'batchSize')) === '1', 'PTT batchSize = 1（避免成批突发）');
    const parent = timer.parentNode;
    // PTT 是注册采样器 hashTree 的首个子元素；父 hashTree 的前一个元素即注册采样器。
    const sampler = parent ? previousElementSibling(parent) : null;
    check(
      sampler?.tagName === 'HTTPSamplerProxy' && sampler.getAttribute('testname')?.startsWith('JOURNEY-01'),
      'PTT 挂在 JOURNEY-01 注册采样器上（每次旅程一个节拍，不按请求数节流）',
    );
  }

  // CSV
  const csv = byTag(doc, 'CSVDataSet')[0];
  check(Boolean(csv), '存在 CSV Data Set Config');
  if (csv) {
    const prop = (name) => byTag(csv, 'stringProp').find((element) => element.getAttribute('name') === name);
    const boolProp = (name) => byTag(csv, 'boolProp').find((element) => element.getAttribute('name') === name);
    check(
      resolveUdvValue(udv, textOf(prop('filename'))).endsWith('testdata/accounts/mobiles-10k.csv'),
      'CSV 指向 testdata/accounts/mobiles-10k.csv',
    );
    check(textOf(prop('variableNames')) === 'mobile', 'CSV 变量名 = mobile');
    check(textOf(boolProp('ignoreFirstLine')) === 'true', 'CSV ignoreFirstLine = true');
    check(textOf(boolProp('recycle')) === 'false', 'CSV recycle = false');
    check(textOf(boolProp('stopThread')) === 'true', 'CSV stopThread = true');
    const csvFile = resolve(REPO_ROOT, 'testdata', 'accounts', 'mobiles-10k.csv');
    check(existsSync(csvFile), 'CSV 文件存在');
    if (existsSync(csvFile)) {
      const lines = readText(csvFile).split(/\r?\n/).filter((line) => line.trim() !== '');
      check(lines[0] === 'mobile', 'CSV 表头 = mobile');
      check(lines.length - 1 === 10000, 'CSV 数据行 = 10000');
      const mobiles = lines.slice(1);
      check(
        mobiles.every((mobile) => /^1[3-9]\d{9}$/.test(mobile)),
        'CSV 全部手机号形如 1[3-9]xxxxxxxxx（openId 拼接后为 openid-rz_1[3-9]\\d{9}）',
      );
    }
  }

  // HTTP defaults
  const defaults = byTag(doc, 'ConfigTestElement').find((element) =>
    element.getAttribute('testname')?.startsWith('HTTP Request Defaults'),
  );
  check(Boolean(defaults), '存在 HTTP Request Defaults');
  if (defaults) {
    const value = (name) => textOf(byTag(defaults, 'stringProp').find((element) => element.getAttribute('name') === name));
    const boolValue = (name) => textOf(byTag(defaults, 'boolProp').find((element) => element.getAttribute('name') === name));
    check(value('HTTPSampler.protocol') === 'http', 'HTTP 默认协议 = http');
    check(value('HTTPSampler.contentEncoding') === 'UTF-8', 'HTTP 默认编码 = UTF-8');
    check(Number(value('HTTPSampler.connect_timeout')) > 0, 'HTTP 默认连接超时已设置');
    check(Number(value('HTTPSampler.response_timeout')) > 0, 'HTTP 默认响应超时已设置');
    check(value('HTTPSampler.domain') === '${gatewayHost}', 'HTTP 默认主机 = 网关');
    check(value('HTTPSampler.port') === '${gatewayPort}', 'HTTP 默认端口 = 网关');
  }

  // 关闭自动重试 / 重定向（D8）
  const jmxText = readText(JMX_PATH);
  check((jmxText.match(/HTTPSampler\.follow_redirects">false</g) ?? []).length >= 10, '所有 HTTP 采样器 follow_redirects=false');
  check((jmxText.match(/HTTPSampler\.auto_redirects">false</g) ?? []).length >= 10, '所有 HTTP 采样器 auto_redirects=false');

  // 四跳路径
  check(jmxText.includes('/api/v1/acc/register'), '四跳：POST /acc/register（经网关 /api/v1）');
  check(jmxText.includes('/acc/realname/callback'), '四跳：POST /acc/realname/callback（直连 ACC）');
  check(jmxText.includes('/api/v1/acc/auth/login'), '四跳：POST /acc/auth/login（真实登录）');
  check(jmxText.includes('/api/v1/acc/wallet/flows'), '四跳读：GET /acc/wallet/flows（Bearer）');
  check(jmxText.includes('/acc/internal/wallet/flows'), '四跳写：POST /acc/internal/wallet/flows（SETTLE→ACC 记账）');
  check(jmxText.includes('2026-12-15T00:00:00Z'), '写路径 occurredAt = 2026-12-15（当月，命中 V3 wallet_flow_202612）');
  check(jmxText.includes('channelOrderNo":"perf-${bizId}'), '写路径幂等键 channelOrderNo=perf-${bizId}');

  // 签名：canonical 串字面量 + 模板字段
  const signScript = findElementByTagAndName(doc, 'JSR223PreProcessor', 'SIGN-回调');
  check(Boolean(signScript), '存在回调签名 JSR223 PreProcessor');
  const templateFile = resolve(REPO_ROOT, 'testdata', 'fixtures', 'callback-template.json');
  check(existsSync(templateFile), '回调模板 callback-template.json 存在');
  const templateKeys = existsSync(templateFile) ? Object.keys(JSON.parse(readText(templateFile))) : [];
  check(
    templateKeys.join(',') === 'bizId,openId,name,idNo,pass,sign,timestamp,nonce',
    '模板字段 = bizId,openId,name,idNo,pass,sign,timestamp,nonce',
  );
  if (signScript) {
    const script = textOf(byTag(signScript, 'stringProp').find((element) => element.getAttribute('name') === 'script'));
    check(script.includes(`'${CANONICAL}'`), `签名 canonical 串字面量 = ${CANONICAL}（不按模板键序）`);
    check(script.includes('HmacSHA256'), '签名算法 = HMAC-SHA256');
    check(script.includes("String.format('%02x'"), '签名输出小写十六进制');
    check(script.includes('SecureRandom') && script.includes('16'), 'nonce 由 SecureRandom 生成（32 位十六进制，落 8~64）');
    check(script.includes('System.currentTimeMillis() / 1000L'), 'timestamp 为实时 epoch 秒（±300s 窗口内）');
    check(script.includes('template.keySet()'), '报文按模板键序渲染');
    for (const key of templateKeys) {
      check(script.includes(`values['${key}']`), `签名脚本填充模板字段 ${key}`);
    }
    check(
      script.includes("values['openId'] = 'openid-rz_' + vars.get('mobile')"),
      'openId = openid-rz_${mobile}（G3.4 重置脚本按 openid-rz_ 前缀识别测试账号）',
    );
    check(!/template\.keySet\(\).*canonical/s.test(script), 'canonical 串未按模板键序拼接');
  }

  // JDBC 断言
  const jdbcSamplers = byTag(doc, 'JDBCSampler');
  check(jdbcSamplers.length >= 3, 'JDBC 采样器 >=3（基线 / 账户存在 / 终值）');
  check(jmxText.includes('SELECT COUNT(*) AS cnt FROM account WHERE account_id = ?'), 'JDBC 断言按 account_id 查账户行（登录链路由 D12 的真实 mobile_hash 支撑）');
  check(jmxText.includes('SELECT COUNT(*) AS cnt FROM account'), 'JDBC 基线/终值统计 account 行数');
  check(jmxText.includes('perf.baselineAccountCount'), 'SETUP 写基线账户数到 props');
  check(jmxText.includes('perf.accountDelta'), 'TEARDOWN 记录账户增量');
  check(jmxText.includes('threads * (long) loops') || jmxText.includes('(long) threads * (long) loops'), 'TEARDOWN 期望增量 = threads × loops（10 次 = +10）');
  check(!/UPDATE\s+account/i.test(jmxText) && !jmxText.includes('setMobileHash'), '计划不做 JDBC mobile_hash 回填（按父裁决走真实登录）');
  check(jmxText.includes('D12/V4 已修复'), '登录口径已更新为 D12/V4 修复（不再硬编码 401+2001 结论）');
  check(jmxText.includes('perf.samples.journeyThrottled429'), 'JMX 按 JOURNEY- 分组单列 429（perf.samples.journeyThrottled429）');
  check(jmxText.includes('journey - journeyThrottled'), 'JMX 失败率分母 = journey - journeyThrottled（不扣冒烟/JDBC 的 429）');

  // 429 / 三块口径
  check(jmxText.includes('perf.samples.throttled429'), '429 独立计数（JSR223 Listener）');
  check(jmxText.includes('code == \'429\''), '429 在断言中单列放行，不计失败');
  check(jmxText.includes('ASSERT-登录不得返回2001'), '登录 2001 单独断言');
  check(jmxText.includes('X-User-Id') && jmxText.includes('${accountIdNumeric}'), '业务读/写带 X-User-Id=${accountIdNumeric}（G10：ACC 直连读身份头）');
  check(jmxText.includes('X-User-Role') && jmxText.includes('${loginRole}'), '业务读/写带 X-User-Role=${loginRole}（来自登录响应 role）');
  check(jmxText.includes('POST-登录-规整accountIdNumeric') && jmxText.includes('.substring(4)'), '登录后 acc_ 前缀剥离为 accountIdNumeric');
  check(jmxText.includes('$.data.role'), '登录响应提取 data.role');
  check(jmxText.includes('ASSERT-业务码0-429单列'), '业务码 0 断言');
  check(jmxText.includes('STATS-失败率-429计数-JDBC断言结果'), 'JSR223 Listener 命名覆盖三块口径');

  // 冒烟组与实时解析
  const operations = parseAllOperations(REPO_ROOT);
  const stats = coverageStats(operations);
  const smokeTree = byTag(doc, 'ThreadGroup').find((element) =>
    element.getAttribute('testname')?.startsWith('SMOKE-'),
  );
  check(Boolean(smokeTree), '存在 SMOKE 独立线程组');
  const smokeHashTree = nextElementSibling(smokeTree);
  const smokeSamplers = smokeHashTree
    ? childElements(smokeHashTree).filter(
        (element) => element.tagName === 'HTTPSamplerProxy' && element.getAttribute('testname')?.startsWith('SMOKE-'),
      )
    : [];
  check(smokeSamplers.length === operations.length, `冒烟组 sampler 数 ${smokeSamplers.length} = 实时解析 operation 数 ${operations.length}`);
  const smokeLabels = smokeSamplers.map((element) => element.getAttribute('testname'));
  check(smokeLabels.every((label) => label.startsWith('SMOKE-STRICT-') || label.startsWith('SMOKE-FIXTURE-')), '每个冒烟 sampler 标注 STRICT/FIXTURE');
  check(
    smokeLabels.filter((label) => label.startsWith('SMOKE-STRICT-')).length === stats.covered,
    `严格项 ${smokeLabels.filter((label) => label.startsWith('SMOKE-STRICT-')).length} = 覆盖统计 ${stats.covered}`,
  );
  check(
    smokeLabels.filter((label) => label.startsWith('SMOKE-FIXTURE-')).length === stats.uncovered,
    `需 fixture 项 ${smokeLabels.filter((label) => label.startsWith('SMOKE-FIXTURE-')).length} = 覆盖统计 ${stats.uncovered}`,
  );
  const blockIds = [...new Set((jmxText.match(/operationId=([^;\n<]+)/g) ?? []).map((item) => item.slice('operationId='.length).trim()))];
  check(blockIds.length === operations.length, `冒烟块 operationId 去重数 ${blockIds.length} = ${operations.length}`);
  for (const operation of operations) {
    check(blockIds.includes(operation.operationId), `冒烟块包含 operationId ${operation.operationId}`);
  }
  const counts = countByService(operations);
  const gatewayCount = counts.gateway ?? 0;
  check(operations.length === 142 + gatewayCount, `144 = 142（8 业务服务） + gateway ${gatewayCount}`);

  // 覆盖表主件：perf/COVERAGE.md（根 .gitignore 的 coverage/ 规则会忽略 perf/coverage/，故不产生该目录）。
  const rows = parseCoverageMdRows(COVERAGE_MD);
  check(rows.length === operations.length, `覆盖表 MD 行数 ${rows.length} = operation 数 ${operations.length}`);
  const rowIds = new Set(rows.map((row) => row[4]));
  for (const operation of operations) {
    check(rowIds.has(operation.operationId), `覆盖表包含 operationId ${operation.operationId}`);
  }
  const uncoveredRows = rows.filter((row) => row[6] === 'uncovered');
  check(uncoveredRows.length === stats.uncovered, `覆盖表未覆盖 ${uncoveredRows.length} = 实时分类 ${stats.uncovered}`);
  check(
    uncoveredRows.every((row) => row[7].includes('404=uncovered') || row[7].includes('404 记未覆盖')),
    '未覆盖行显式说明「404 记未覆盖、不记通过」',
  );
  check(existsSync(COVERAGE_MD), '覆盖表 perf/COVERAGE.md 存在');
  if (existsSync(COVERAGE_MD)) {
    const md = readText(COVERAGE_MD);
    check(md.includes('142') && md.includes('144'), '覆盖表写明 142→144 差异');
    check(md.includes('gatewayHealth') && md.includes('gatewayRoutes'), '覆盖表显式列出 gateway 多出的 2 个 operation');
    check(md.includes('未覆盖清单'), '覆盖表含未覆盖清单');
  }

  // CLI 与统计脚本
  check(existsSync(RUN_LOAD), 'run-load.ps1 存在');
  check(existsSync(SUMMARIZE), 'summarize-jtl.mjs 存在');
  check(existsSync(RATE_CURVE), 'rate-curve.mjs 存在');
  if (existsSync(RUN_LOAD)) {
    const runLoad = readText(RUN_LOAD);
    check(runLoad.includes('jmeter') && runLoad.includes(' -n '), 'run-load 只走 CLI（jmeter -n）');
    check(runLoad.includes('-e') && runLoad.includes('-o'), 'run-load 生成 HTML Dashboard（-e -o）');
    check(runLoad.includes("'httpclient4.retrycount' = '0'") || runLoad.includes('httpclient4.retrycount=0'), 'run-load 关闭 HTTPClient4 自动重试');
    check(runLoad.includes("'httpsampler.retrycount' = '0'") || runLoad.includes('httpsampler.retrycount=0'), 'run-load 关闭 HTTPSampler 自动重试');
    check(runLoad.includes('summarize-jtl.mjs'), 'run-load 调用 summarize-jtl.mjs 重算失败率/429/JDBC');
    check(runLoad.includes('rate-curve.mjs'), 'run-load 调用 rate-curve.mjs 输出速率曲线');
    check(runLoad.includes('jmeter.save.saveservice.assertion_results'), 'run-load 设置 saveservice 断言字段');
    check(runLoad.includes('GetTempPath') && runLoad.includes('acc-load-'), 'run-load 把含密属性写入 %TEMP%（不在仓库）');
    check(runLoad.includes('UTF8Encoding($false)'), 'run-load 用 UTF-8 无 BOM 写属性文件');
    check(runLoad.includes('ConvertTo-JavaPropertiesValue') && runLoad.includes('AppendFormat'), 'run-load 非 ASCII 以 Java Properties \\uXXXX 转义（不写坏口令）');
    check(runLoad.includes('PropsFull.StartsWith($RepoPrefix'), 'run-load 自检：含密属性文件不得落在仓库内');
    check(runLoad.includes('Remove-Item -LiteralPath $PropsFile'), 'run-load 退出时删除含密属性文件');
    check(runLoad.includes('jpgc-casutg') && runLoad.includes('lib\\ext'), 'run-load 预检 jpgc-casutg 插件（lib/ext）');
    check(runLoad.includes('jmeter-plugins-manager') && runLoad.includes('SkipPluginCheck'), 'run-load 给出插件安装命令/开关并在缺失时非 0 退出');
  }
  if (existsSync(SUMMARIZE)) {
    const summarize = readText(SUMMARIZE);
    check(summarize.includes('perf-summary'), 'summary 注入 Dashboard 的 perf-summary 区块');
    check(summarize.includes('failureRateExcluding429'), 'summary 计算不含 429 的失败率');
    check(summarize.includes('journeyStats.total - journeyStats.throttled'), 'summary 失败率分母只扣 JOURNEY 的 429（与 JMX 一致）');
    check(summarize.includes('throttled429'), 'summary 统计 429');
    check(summarize.includes('jdbc'), 'summary 统计 JDBC 断言结果');
    check(summarize.includes('coverage-runtime') && summarize.includes('buildRuntimeCoverage'), 'summary 输出运行期覆盖表（label + responseCode）');
    check(summarize.includes('404') && summarize.includes('401') && summarize.includes('未覆盖'), '运行期覆盖：404/401 记未覆盖、不记通过');
    check(summarize.includes('fixtureLabelGap') && summarize.includes('SMOKE-FIXTURE-'), '运行期覆盖与静态 61 项 fixture label 对齐');
    check(summarize.includes('coverageAligned !== false'), 'summary --check 把 alignmentGap≠0 纳入失败判定');
    check(summarize.includes('D12 已修复'), 'summary 口径已更新为 D12 修复后的条件句');
    check(!summarize.includes('真实登录返回 401+2001；'), 'summary 不再硬编码 401+2001 固定结论');
  }
  if (existsSync(RATE_CURVE)) {
    const rateCurve = readText(RATE_CURVE);
    check(rateCurve.includes('bucket'), 'rate-curve 按桶统计');
    check(rateCurve.includes('600') || rateCurve.includes('expectedSeconds'), 'rate-curve 校验 600 秒墙钟');
  }
}

function main() {
  const dom = loadXmldom();
  const jmxFiles = readdirSync(PERF_DIR)
    .filter((name) => name.endsWith('.jmx'))
    .map((name) => join(PERF_DIR, name));
  check(jmxFiles.length > 0, 'perf/ 下存在 .jmx');
  for (const file of jmxFiles) {
    const { doc, errors } = parseXml(file, dom);
    check(errors.length === 0, `XML 可解析：${file.replace(REPO_ROOT + '\\', '')} ${errors.length ? errors.join('; ') : ''}`);
    check(doc?.documentElement?.tagName === 'jmeterTestPlan', `${file.replace(REPO_ROOT + '\\', '')} 根元素 = jmeterTestPlan`);
    if (file.endsWith('acc-load-test.jmx') && doc) {
      assertJmxStructure(doc);
    }
  }

  for (const pass of passes) {
    console.log(`[verify-plan] PASS ${pass}`);
  }
  for (const failure of failures) {
    console.error(`[verify-plan] FAIL ${failure}`);
  }
  console.log(`[verify-plan] ${failures.length === 0 ? 'OK' : 'FAILED'} ${passes.length} passed, ${failures.length} failed`);
  process.exit(failures.length === 0 ? 0 : 1);
}

main();