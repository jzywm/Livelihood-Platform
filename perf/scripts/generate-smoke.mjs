#!/usr/bin/env node
/**
 * 冒烟组生成器（OpenSpec add-load-test-harness · tasks 4.4 / design D10）。
 *
 * 从 `services/<svc>/docs/openapi.yaml` 实时解析全部 operation，生成：
 *   1) `perf/acc-load-test.jmx` 中 `<!-- GENERATED-SMOKE:BEGIN/END -->` 之间的 144 个 HTTP sampler；
 *   2) `perf/COVERAGE.md`（逐 operation 覆盖表 + 142→144 差异说明）。
 *
 * 用法：
 *   node perf/scripts/generate-smoke.mjs            # 写入 JMX 与覆盖表
 *   node perf/scripts/generate-smoke.mjs --check    # 只校验，不写文件（exit 0 = 与 openapi 一致）
 *
 * 口径：
 *   - operation 数以实时解析为准，不硬编码 142；
 *   - 严格项（无必填 path 参数、无 ID 类必填 query）：断言非 5xx 且非 404；
 *   - 需 fixture 项：仍各发 1 次（path 占位符 1），404 记「未覆盖」不记通过。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASELINE_OPERATION_COUNT,
  REPO_ROOT,
  buildCoverageMarkdown,
  buildSmokeBlockXml,
  countByService,
  coverageStats,
  parseAllOperations,
  SERVICES,
} from './lib/openapi-ops.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const JMX_PATH = resolve(HERE, '..', 'acc-load-test.jmx');
const MD_PATH = resolve(HERE, '..', 'COVERAGE.md');
const BEGIN = '<!-- GENERATED-SMOKE:BEGIN -->';
const END = '<!-- GENERATED-SMOKE:END -->';

const args = new Set(process.argv.slice(2));
const checkOnly = args.has('--check');

function fail(message) {
  console.error(`[generate-smoke] FAIL ${message}`);
  process.exit(1);
}

function readText(file) {
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function extractBlock(jmx) {
  const start = jmx.indexOf(BEGIN);
  const stop = jmx.indexOf(END);
  if (start < 0 || stop < 0 || stop < start) {
    fail(`JMX 缺少生成标记 ${BEGIN} ... ${END}`);
  }
  if (jmx.indexOf(BEGIN, start + BEGIN.length) >= 0 || jmx.indexOf(END, stop + END.length) >= 0) {
    fail('JMX 生成标记重复出现，请只保留一组');
  }
  return jmx.slice(start + BEGIN.length, stop).trim();
}

function operationIdsInBlock(block) {
  const ids = [];
  const regex = /operationId=([^;\n<]+)/g;
  let match;
  while ((match = regex.exec(block)) !== null) {
    ids.push(match[1].trim());
  }
  return ids;
}

function readCoverageMd() {
  if (!existsSync(MD_PATH)) {
    return null;
  }
  const ids = [];
  let uncovered = 0;
  for (const line of readText(MD_PATH).split(/\r?\n/)) {
    if (!line.startsWith('|')) {
      continue;
    }
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 10 || !/^\d+$/.test(cells[1])) {
      continue;
    }
    ids.push(cells[5].replace(/`/g, '').trim());
    if (!cells[7].replace(/\*/g, '').includes('已覆盖')) {
      uncovered += 1;
    }
  }
  return { ids, uncovered };
}

function main() {
  if (!existsSync(JMX_PATH)) {
    fail(`JMX 不存在：${JMX_PATH}`);
  }
  const operations = parseAllOperations(REPO_ROOT);
  const counts = countByService(operations);
  const stats = coverageStats(operations);
  const expectedBlock = buildSmokeBlockXml(operations);
  const jmx = readText(JMX_PATH);
  const currentBlock = extractBlock(jmx);

  const problems = [];
  if (checkOnly && currentBlock !== expectedBlock.trim()) {
    problems.push('JMX 冒烟块与 openapi 实时解析结果不一致（请运行 --write 重新生成）');
  }

  const blockIds = operationIdsInBlock(expectedBlock);
  if (blockIds.length !== operations.length) {
    problems.push(`生成块 operationId 数 ${blockIds.length} != 解析数 ${operations.length}`);
  }
  const expectedIds = new Set(operations.map((operation) => operation.operationId));
  for (const id of blockIds) {
    if (!expectedIds.has(id)) {
      problems.push(`生成块出现未知 operationId：${id}`);
    }
  }

  if (checkOnly) {
    const coverage = readCoverageMd();
    if (coverage === null) {
      problems.push(`覆盖表不存在：${MD_PATH}`);
    } else {
      if (coverage.ids.length !== operations.length) {
        problems.push(`覆盖表行数 ${coverage.ids.length} != operation 数 ${operations.length}`);
      }
      const rowIds = new Set(coverage.ids);
      for (const id of expectedIds) {
        if (!rowIds.has(id)) {
          problems.push(`覆盖表缺少 operationId：${id}`);
        }
      }
      if (coverage.uncovered !== stats.uncovered) {
        problems.push(`覆盖表未覆盖行数 ${coverage.uncovered} != 实时分类 ${stats.uncovered}`);
      }
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`[generate-smoke] FAIL ${problem}`);
    }
    process.exit(1);
  }

  if (!checkOnly) {
    const start = jmx.indexOf(BEGIN);
    const stop = jmx.indexOf(END);
    const updated = `${jmx.slice(0, start + BEGIN.length)}\n${expectedBlock}\n${jmx.slice(stop)}`;
    writeFileSync(JMX_PATH, updated, 'utf8');
    writeFileSync(MD_PATH, buildCoverageMarkdown(operations), 'utf8');
  }

  const gatewayCount = counts.gateway ?? 0;
  console.log(`[generate-smoke] ${checkOnly ? 'CHECK OK' : 'WROTE'}`);
  console.log(`  parser            : ${operations[0]?.parserName ?? 'unknown'}`);
  console.log(`  operations        : ${stats.total}（基线 ${BASELINE_OPERATION_COUNT} + gateway ${gatewayCount} = ${BASELINE_OPERATION_COUNT + gatewayCount}）`);
  console.log(`  per-service       : ${SERVICES.map((service) => `${service.id}=${counts[service.id]}`).join(' ')}`);
  console.log(`  covered/uncovered : ${stats.covered}/${stats.uncovered}（严格项断言非 5xx 且非 404；需 fixture 项 404 记未覆盖）`);
  console.log(`  jmx               : ${JMX_PATH}`);
  console.log(`  coverage          : ${MD_PATH}`);
}

main();