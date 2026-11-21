#!/usr/bin/env node
/**
 * 契约派生:14 份业务契约 → src/generated/<svc>.d.ts(openspec 变更 add-frontend-utils / design.md D1)
 *
 * 一份契约一个声明文件,再由 src/generated/index.ts 以命名空间聚合
 * (`export type * as acc from './acc'`)。不合成单文档:14 份契约里 Envelope、
 * PageResult 等 schema 同名,合并会互相覆盖。
 *
 * 边界:网关生成物 src/generated/gateway.d.ts **不由本脚本产出**(`gen:gateway` 单独维护),
 * 因此 14 个业务服务里不含 gateway。
 *
 * 可重复执行与确定性:每次全量覆盖写,输出只由契约内容决定 —— openapi-typescript 的
 * astToString 不注入时间戳、随机值或绝对路径,同一份契约重复生成字节完全一致;
 * 这也是 scripts/check-contract-drift.mjs 能逐字节比对的前提。
 *
 * 用法:
 *   node scripts/gen-types.mjs                  # 写入包内 src/generated/
 *   node scripts/gen-types.mjs --out-dir <dir>  # 写入指定目录(漂移检查/本地复核用)
 *
 * 退出码:0 生成成功;1 任一契约解析失败或参数错误(临时目录内不留半成品,见调用方)
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import openapiTS, { COMMENT_HEADER, astToString } from 'openapi-typescript'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
/** packages/api-client */
export const PACKAGE_ROOT = resolve(SCRIPT_DIR, '..')
/** 仓库根目录 */
export const REPO_ROOT = resolve(PACKAGE_ROOT, '..', '..')
/** 入库生成物目录 */
export const DEFAULT_OUT_DIR = join(PACKAGE_ROOT, 'src', 'generated')

/**
 * 14 个业务服务(与 tasks.md 1.1 的清单一致,增删须同批评审)。
 * gateway 是网关自身契约,生成物单独维护,不在本清单内。
 */
export const BUSINESS_SERVICES = Object.freeze([
  'acc',
  'aicore',
  'assist',
  'civic',
  'cred',
  'dash',
  'delivery',
  'emp',
  'prod',
  'profile',
  'settle',
  'ticket',
  'trace',
  'trade',
])

/** 仓库内路径显示为相对路径(便于 CI 日志定位),仓库外保持绝对路径 */
function displayPath(absPath) {
  const rel = relative(REPO_ROOT, absPath)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return absPath.split(sep).join('/')
  return rel.split(sep).join('/')
}

/** 某业务服务的契约路径:services/<svc>/docs/openapi.yaml */
export function contractPath(service) {
  return join(REPO_ROOT, 'services', service, 'docs', 'openapi.yaml')
}

/**
 * 依次生成指定服务的类型声明(默认 14 个业务服务 → 入库目录)。
 * @param {{ outDir?: string, services?: readonly string[] }} [options]
 * @returns {Promise<Array<{ service: string, target: string, bytes: number }>>}
 */
export async function generateTypes(options = {}) {
  const { outDir = DEFAULT_OUT_DIR, services = BUSINESS_SERVICES } = options
  const targetDir = isAbsolute(outDir) ? outDir : resolve(process.cwd(), outDir)
  await mkdir(targetDir, { recursive: true })

  const results = []
  for (const service of services) {
    // 必须传 URL:openapiTS 只在来源是 URL/对象时才当契约读取,普通字符串会被当作 YAML 内容。
    // cwd 让契约里的相对 $ref(如 ../../_common/openapi.yaml)按文件所在目录解析。
    const sourceUrl = pathToFileURL(contractPath(service))
    const ast = await openapiTS(sourceUrl, { cwd: new URL('./', sourceUrl) })
    // 与 openapi-typescript CLI 落盘内容同口径:头部注释 + AST 打印结果(结尾单个换行)
    const contents = COMMENT_HEADER + astToString(ast)
    const target = join(targetDir, service + '.d.ts')
    await writeFile(target, contents, 'utf8')
    results.push({ service, target, bytes: Buffer.byteLength(contents, 'utf8') })
  }
  return results
}

const USAGE = '用法:node scripts/gen-types.mjs [--out-dir <dir>]'

/**
 * @param {string[]} argv
 * @returns {{ outDir: string } | null} null 表示打印用法后正常退出
 */
function parseArgs(argv) {
  let outDir = DEFAULT_OUT_DIR
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') return null
    if (arg === '--out-dir') {
      i += 1
      if (i >= argv.length || argv[i] === '') throw new Error('--out-dir 缺少目录参数')
      outDir = argv[i]
    } else if (arg.startsWith('--out-dir=')) {
      outDir = arg.slice('--out-dir='.length)
      if (outDir === '') throw new Error('--out-dir 缺少目录参数')
    } else {
      throw new Error('未知参数 ' + arg)
    }
  }
  return { outDir }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2))
  if (!parsed) {
    console.log(USAGE)
    return
  }

  const startedAt = Date.now()
  const results = await generateTypes({ outDir: parsed.outDir })
  for (const { service, target, bytes } of results) {
    console.log('  ✓ ' + service.padEnd(9) + ' → ' + displayPath(target) + ' (' + bytes + ' B)')
  }
  if (results.length > 0) {
    const dir = dirname(results[0].target)
    console.log(
      '契约类型生成完成:' +
        results.length +
        ' 份业务契约 → ' +
        displayPath(dir) +
        ',耗时 ' +
        (Date.now() - startedAt) +
        ' ms',
    )
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  main().catch((error) => {
    console.error('✗ 契约类型生成失败:' + (error instanceof Error ? error.message : String(error)))
    process.exit(1)
  })
}
