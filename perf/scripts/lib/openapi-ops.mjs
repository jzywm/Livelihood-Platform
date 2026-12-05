/**
 * OpenAPI operation 解析（G6 / tasks 4.4，design D10）。
 *
 * 唯一口径：`services/<svc>/docs/openapi.yaml` 实时解析，不硬编码 operation 数量。
 * 任务原文写 142，实际为 144：142 = 8 个业务服务之和（acc 21 / aicore 13 / assist 8 /
 * cred 14 / delivery 38 / prod 18 / profile 11 / trade 19），另加 gateway 的 2 个运维
 * operation（/gateway/health、/gateway/routes）= 144。覆盖表会显式列出这两个。
 *
 * 本模块只做「解析 + 分类 + 生成覆盖行」，不写文件；generate-smoke.mjs / verify-plan.mjs 共用。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** 冒烟组 9 个服务的直连基址（端口取自 services/gateway application.yml 路由表，非自拟）。 */
export const SERVICES = [
  { id: 'acc', label: 'ACC 账户', hostVar: 'accDirectHost', portVar: 'accDirectPort', defaultHost: '127.0.0.1', defaultPort: 8080 },
  { id: 'aicore', label: 'AICORE AI 核心', hostVar: 'aicoreHost', portVar: 'aicorePort', defaultHost: '127.0.0.1', defaultPort: 8083 },
  { id: 'assist', label: 'ASSIST 助手', hostVar: 'assistHost', portVar: 'assistPort', defaultHost: '127.0.0.1', defaultPort: 8082 },
  { id: 'cred', label: 'CRED 信用', hostVar: 'credHost', portVar: 'credPort', defaultHost: '127.0.0.1', defaultPort: 8085 },
  { id: 'delivery', label: 'DELIVERY 配送', hostVar: 'deliveryHost', portVar: 'deliveryPort', defaultHost: '127.0.0.1', defaultPort: 8084 },
  { id: 'gateway', label: 'GATEWAY 网关', hostVar: 'gatewayHost', portVar: 'gatewayPort', defaultHost: '127.0.0.1', defaultPort: 8081 },
  { id: 'prod', label: 'PROD 商品', hostVar: 'prodHost', portVar: 'prodPort', defaultHost: '127.0.0.1', defaultPort: 8086 },
  { id: 'profile', label: 'PROFILE 画像', hostVar: 'profileHost', portVar: 'profilePort', defaultHost: '127.0.0.1', defaultPort: 8088 },
  { id: 'trade', label: 'TRADE 交易', hostVar: 'tradeHost', portVar: 'tradePort', defaultHost: '127.0.0.1', defaultPort: 8087 },
];

export const METHODS = ['get', 'post', 'put', 'delete', 'patch'];

/** 任务原文的 142 基线：8 个业务服务（不含 gateway 运维接口）。 */
export const BASELINE_OPERATION_COUNT = 142;

const ID_QUERY_NAMES = new Set([
  'bizId', 'orderId', 'merchantId', 'itemId', 'bindingId', 'taskId', 'userId',
  'riderId', 'accountId', 'skuId', 'flowId', 'reconcileId', 'sessionId', 'reviewId',
]);

/** 从仓库实际依赖里找 YAML 解析器（根 package.json 未声明 yaml，js-yaml 由 eslint 传递安装）。 */
export function loadYamlParser() {
  const require = createRequire(import.meta.url);
  for (const name of ['js-yaml', 'yaml']) {
    try {
      const mod = require(name);
      const parse = mod.load ?? mod.parse ?? mod.default?.load;
      if (typeof parse === 'function') {
        return { name, parse };
      }
    } catch {
      // 继续尝试 pnpm 传递依赖。
    }
  }
  const pnpmDir = join(REPO_ROOT, 'node_modules', '.pnpm');
  if (existsSync(pnpmDir)) {
    const dirs = readdirSync(pnpmDir)
      .filter((entry) => entry.startsWith('js-yaml@') || entry.startsWith('yaml@'))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const moduleName = dir.startsWith('js-yaml@') ? 'js-yaml' : 'yaml';
      try {
        const mod = require(join(pnpmDir, dir, 'node_modules', moduleName));
        const parse = mod.load ?? mod.parse ?? mod.default?.load;
        if (typeof parse === 'function') {
          return { name: `${moduleName}@${dir.split('@')[1]}`, parse };
        }
      } catch {
        // 继续。
      }
    }
  }
  throw new Error(
    '缺少 YAML 解析器：请先 `pnpm install`（仓库内经 eslint 传递安装 js-yaml），或安装 js-yaml。',
  );
}

/** XML 文本转义（JMX 的 stringProp 内容）。 */
export function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** XML 属性值转义（双引号）。 */
export function xmlAttr(value) {
  return xmlEscape(value).replace(/"/g, '&quot;');
}

function schemaPlaceholder(schema = {}, name = '') {
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return String(schema.enum[0]);
  }
  if (schema.format === 'date') {
    return '2026-01-01';
  }
  if (schema.format === 'date-time') {
    return '2026-01-01T00:00:00Z';
  }
  if (schema.type === 'boolean') {
    return 'true';
  }
  if (schema.type === 'integer' || schema.type === 'number') {
    return '1';
  }
  if (schema.type === 'array') {
    return '';
  }
  // 标识类字符串统一用 1：对 long/string 两种实现都能通过反序列化，不会因类型转换抛 500。
  return name && ID_QUERY_NAMES.has(name) ? '1' : '1';
}

function isFixtureParam(param) {
  if (param.in === 'path') {
    return true;
  }
  if (param.in === 'query' && param.required) {
    const name = param.name ?? '';
    return ID_QUERY_NAMES.has(name) || /Id$/.test(name) || /id$/.test(name);
  }
  return false;
}

function contentKind(contentTypes) {
  if (contentTypes.some((type) => type.includes('multipart/form-data'))) {
    return 'multipart';
  }
  if (contentTypes.some((type) => type.includes('octet-stream') || type.includes('binary'))) {
    return 'binary';
  }
  if (contentTypes.some((type) => type.includes('json'))) {
    return 'json';
  }
  return contentTypes.length > 0 ? 'other' : 'none';
}

/**
 * 解析一个服务的 openapi，返回 operation 列表。
 *
 * @param {{id:string,label:string,hostVar:string,portVar:string,defaultHost:string,defaultPort:number}} service
 * @param {string} [repoRoot]
 */
export function parseServiceOperations(service, repoRoot = REPO_ROOT) {
  const { parse, name: parserName } = loadYamlParser();
  const file = join(repoRoot, 'services', service.id, 'docs', 'openapi.yaml');
  if (!existsSync(file)) {
    throw new Error(`openapi 不存在：${file}`);
  }
  // 统一去掉 BOM，避免 js-yaml 对首行 key 的解析异常。
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const doc = parse(text);
  const operations = [];
  for (const [path, pathItem] of Object.entries(doc.paths ?? {})) {
    for (const method of METHODS) {
      const op = pathItem?.[method];
      if (!op) {
        continue;
      }
      const parameters = [...(pathItem.parameters ?? []), ...(op.parameters ?? [])]
        .filter((param) => param && param.in && !param.$ref)
        .map((param) => ({
          name: param.name ?? '',
          in: param.in,
          required: param.required === true,
          schema: param.schema ?? {},
        }));
      const pathParams = parameters.filter((param) => param.in === 'path');
      const requiredQuery = parameters.filter((param) => param.in === 'query' && param.required);
      const requiredHeaders = parameters.filter((param) => param.in === 'header' && param.required);
      const contentTypes = op.requestBody?.content ? Object.keys(op.requestBody.content) : [];
      const bodyKind = contentKind(contentTypes);
      const bodyRequired = op.requestBody?.required === true;
      const operationId = op.operationId || `${method}_${path.replace(/[^A-Za-z0-9]+/g, '_')}`;

      const fixtureReasons = [];
      if (pathParams.length > 0) {
        fixtureReasons.push(`路径参数 ${pathParams.map((param) => `{${param.name}}`).join(',')}`);
      }
      for (const param of requiredQuery) {
        if (isFixtureParam(param)) {
          fixtureReasons.push(`必填查询参数 ${param.name}`);
        }
      }
      if (bodyKind === 'multipart' || bodyKind === 'binary') {
        fixtureReasons.push(`请求体需 ${bodyKind} fixture`);
      }

      // 冒烟 URL：path 占位符统一 1，必填 query 按 schema 给确定性占位值。
      let requestPath = path.replace(/\{([^}]+)\}/g, (_, name) => schemaPlaceholder({}, name));
      const queryPairs = requiredQuery.map((param) => {
        const value = schemaPlaceholder(param.schema, param.name);
        return `${encodeURIComponent(param.name)}=${encodeURIComponent(value)}`;
      });
      if (queryPairs.length > 0) {
        requestPath += `${requestPath.includes('?') ? '&' : '?'}${queryPairs.join('&')}`;
      }

      const labelSafe = operationId.replace(/[^A-Za-z0-9_.-]/g, '_');
      operations.push({
        service: service.id,
        serviceLabel: service.label,
        hostVar: service.hostVar,
        portVar: service.portVar,
        method: method.toUpperCase(),
        path,
        requestPath,
        operationId,
        labelSafe,
        pathParams: pathParams.map((param) => param.name),
        requiredQuery: requiredQuery.map((param) => param.name),
        requiredHeaders: requiredHeaders.map((param) => param.name),
        bodyRequired,
        bodyKind,
        needsFixture: fixtureReasons.length > 0,
        fixtureReason: fixtureReasons.join('；'),
        strict: fixtureReasons.length === 0,
        parserName,
      });
    }
  }
  return operations;
}

/** 解析全部 9 个服务，按服务登记顺序输出。 */
export function parseAllOperations(repoRoot = REPO_ROOT) {
  const all = [];
  for (const service of SERVICES) {
    all.push(...parseServiceOperations(service, repoRoot));
  }
  return all;
}

/** 服务计数表：{ acc: 21, ... }。 */
export function countByService(operations) {
  const counts = Object.fromEntries(SERVICES.map((service) => [service.id, 0]));
  for (const operation of operations) {
    counts[operation.service] = (counts[operation.service] ?? 0) + 1;
  }
  return counts;
}

/** 覆盖状态：严格 = 已覆盖；需 fixture = 未覆盖（发送 1 次，404 记未覆盖）。 */
export function coverageStats(operations) {
  const covered = operations.filter((operation) => operation.strict).length;
  return {
    total: operations.length,
    covered,
    uncovered: operations.length - covered,
  };
}

/** 生成单个冒烟 sampler 的 JMX 片段（HTTPSamplerProxy + 空 hashTree）。 */
export function buildSmokeSamplerXml(operation, index) {
  const prefix = operation.strict ? 'SMOKE-STRICT' : 'SMOKE-FIXTURE';
  const label = `${prefix}-${operation.service}-${String(index).padStart(3, '0')}-${operation.method}-${operation.labelSafe}`;
  const comments = [
    `service=${operation.service}`,
    `operationId=${operation.operationId}`,
    `method=${operation.method}`,
    `path=${operation.path}`,
    `coverage=${operation.strict ? 'COVERED' : 'UNCOVERED'}`,
    operation.fixtureReason ? `reason=${operation.fixtureReason}` : '',
  ].filter(Boolean).join(';');

  const hasBody = ['POST', 'PUT', 'PATCH'].includes(operation.method) && operation.bodyKind === 'json';
  const args = hasBody
    ? `
        <elementProp name="" elementType="HTTPArgument">
          <boolProp name="HTTPArgument.always_encode">false</boolProp>
          <stringProp name="Argument.value">{}</stringProp>
          <stringProp name="Argument.metadata">=</stringProp>
        </elementProp>`
    : '';

  return `        <HTTPSamplerProxy guiclass="HttpTestSampleGui" testclass="HTTPSamplerProxy" testname="${xmlAttr(label)}" enabled="true">
          <boolProp name="HTTPSampler.postBodyRaw">${hasBody ? 'true' : 'false'}</boolProp>
          <elementProp name="HTTPsampler.Arguments" elementType="Arguments">
            <collectionProp name="Arguments.arguments">${args}
            </collectionProp>
          </elementProp>
          <stringProp name="HTTPSampler.domain">\${${operation.hostVar}}</stringProp>
          <stringProp name="HTTPSampler.port">\${${operation.portVar}}</stringProp>
          <stringProp name="HTTPSampler.protocol">http</stringProp>
          <stringProp name="HTTPSampler.contentEncoding">UTF-8</stringProp>
          <stringProp name="HTTPSampler.path">${xmlEscape(operation.requestPath)}</stringProp>
          <stringProp name="HTTPSampler.method">${operation.method}</stringProp>
          <boolProp name="HTTPSampler.follow_redirects">false</boolProp>
          <boolProp name="HTTPSampler.auto_redirects">false</boolProp>
          <boolProp name="HTTPSampler.use_keepalive">true</boolProp>
          <boolProp name="HTTPSampler.DO_MULTIPART_POST">false</boolProp>
          <stringProp name="HTTPSampler.embedded_url_re"></stringProp>
          <stringProp name="HTTPSampler.connect_timeout">5000</stringProp>
          <stringProp name="HTTPSampler.response_timeout">10000</stringProp>
          <stringProp name="TestPlan.comments">${xmlEscape(comments)}</stringProp>
        </HTTPSamplerProxy>
        <hashTree/>`;
}

/** 生成完整冒烟子树的 XML（供 generate-smoke.mjs 写入 JMX 标记区间）。 */
export function buildSmokeBlockXml(operations) {
  const lines = [];
  lines.push('        <!-- 由 perf/scripts/generate-smoke.mjs 从 services/*/docs/openapi.yaml 生成，勿手改。 -->');
  operations.forEach((operation, index) => {
    lines.push(buildSmokeSamplerXml(operation, index + 1));
  });
  return lines.join('\n');
}

/** 生成 markdown 覆盖表。 */
export function buildCoverageMarkdown(operations, generatedAt = new Date().toISOString()) {
  const stats = coverageStats(operations);
  const counts = countByService(operations);
  const gatewayCount = counts.gateway ?? 0;
  const businessCount = operations.length - gatewayCount;
  const lines = [];
  lines.push('# 全接口冒烟覆盖表（perf/COVERAGE.md）');
  lines.push('');
  lines.push('> 产物：`node perf/scripts/generate-smoke.mjs` 生成；口径：design D10 / tasks 4.4。');
  lines.push('> 断言口径：严格项断言 **非 5xx 且非 404**；需 fixture 项仍各发 1 次，404 记为「未覆盖」不记为通过。');
  lines.push(`> 生成时间：${generatedAt}；解析器：${operations[0]?.parserName ?? 'unknown'}。`);
  lines.push('');
  lines.push('## 1. 总数与差异说明（142 → 144）');
  lines.push('');
  lines.push(`- 实时解析 operation 总数：**${stats.total}**；已覆盖（严格）：**${stats.covered}**；未覆盖（缺 fixture）：**${stats.uncovered}**。`);
  lines.push(`- 任务原文 142 = 8 个业务服务之和（不含 gateway 运维接口）：${businessCount}。`);
  lines.push(`- 当前实测 ${stats.total} = ${businessCount}（8 业务服务） + ${gatewayCount}（gateway 运维接口）= 142 + ${gatewayCount}。`);
  lines.push(`- 多出的 ${gatewayCount} 个 operation（gateway，均为运维接口，非业务契约）：`);
  for (const operation of operations.filter((item) => item.service === 'gateway')) {
    lines.push(`  - \`${operation.method} ${operation.path}\`（operationId: \`${operation.operationId}\`）`);
  }
  lines.push('- 差异原因：任务原文的「9 个服务共 142」把 gateway 计入了服务数，但 142 实际是 8 个业务服务的 operation 之和；');
  lines.push('  gateway 的 2 个运维 operation（health / routes）应显式补入，故为 144。不硬编码 142，以脚本实时解析为准。');
  lines.push('');
  lines.push('## 2. 按服务统计');
  lines.push('');
  lines.push('| 服务 | operation 数 | 已覆盖（严格） | 未覆盖（fixture） |');
  lines.push('|---|---:|---:|---:|');
  for (const service of SERVICES) {
    const list = operations.filter((item) => item.service === service.id);
    const covered = list.filter((item) => item.strict).length;
    lines.push(`| ${service.id}（${service.label}） | ${list.length} | ${covered} | ${list.length - covered} |`);
  }
  lines.push(`| **合计** | **${stats.total}** | **${stats.covered}** | **${stats.uncovered}** |`);
  lines.push('');
  lines.push('## 3. 逐 operation 覆盖明细');
  lines.push('');
  lines.push('| # | 服务 | 方法 | 路径 | operationId | 分类 | 覆盖状态 | 原因 / 断言 |');
  lines.push('|---:|---|---|---|---|---|---|---|');
  operations.forEach((operation, index) => {
    const category = operation.strict ? '严格' : '需 fixture';
    const status = operation.strict ? '已覆盖' : '未覆盖';
    const reason = operation.strict
      ? '已发 1 次；断言非 5xx 且非 404'
      : `${operation.fixtureReason}；已发 1 次，404 记未覆盖`;
    lines.push(
      `| ${index + 1} | ${operation.service} | ${operation.method} | \`${operation.path}\` | \`${operation.operationId}\` | ${category} | **${status}** | ${reason} |`,
    );
  });
  lines.push('');
  lines.push('## 4. 未覆盖清单（显式列 operationId）');
  lines.push('');
  const uncovered = operations.filter((operation) => !operation.strict);
  if (uncovered.length === 0) {
    lines.push('（无）');
  } else {
    for (const operation of uncovered) {
      lines.push(`- \`${operation.operationId}\` — ${operation.method} \`${operation.path}\` — ${operation.fixtureReason}`);
    }
  }
  lines.push('');
  lines.push('## 5. 口径说明');
  lines.push('');
  lines.push('- 冒烟组只断言传输层/路由层，不断言业务码；401/403/400/415 等非 5xx、非 404 响应均视为「路由可达」。');
  lines.push('- 需 fixture 的 operation 统一使用占位符发 1 次（path 参数用 `1`），响应 404 说明资源不存在，');
  lines.push('  无法与「路由未装配」的 404 区分，因此记为「未覆盖」而不是「通过」。');
  lines.push('- 结果单独成表，不进入压测旅程的 P95 统计（JMeter 中为独立线程组，label 前缀 `SMOKE-`）。');
  lines.push('');
  return `${lines.join('\n')}\n`;
}