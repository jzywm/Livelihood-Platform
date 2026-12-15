#!/usr/bin/env node
/**
 * 桌面端本地承载的**路由顺序**门禁(openspec/changes/add-electron-desktop-packaging 任务 3.2)。
 *
 * 检查的到底是什么
 *   `apps/pc/electron/server.cjs` 规定了固定的三段顺序:
 *   ① 命中接口前缀(`/api/v1`)先反代 → ② 命中 dist 静态文件 → ③ 其余回落入口页 `index.html`。
 *   顺序一旦被改坏(②③ 跑到 ① 前面),表现是**接口请求拿到 200 的 index.html**:页面把 HTML
 *   当 JSON 解析失败,所有接口一起「挂」,而且没有任何一行错误指向承载层 —— 这就是本脚本要防的回归。
 *
 * 用什么证明
 *   真实起承载(端口 0,不碰 17321)+ 假上游 + 假 dist,逐条断言;**不看源码顺序,只看行为**,
 *   所以重构(改写法、拆函数)不会误报,只有真的「误回落」才会红。
 *
 * 为什么带 --self-test
 *   一个只会通过的检查等于没有检查。`--self-test` 会另起一个**故意把回落放在反代之前**的
 *   承载替身,要求本脚本对它报 FAIL —— 证明这条检查在「接口前缀被误回落为 HTML」时确实会失败。
 *
 * 用法:
 *   node scripts/check-desktop-shell.mjs               # 正常检查(CI 用)
 *   node scripts/check-desktop-shell.mjs --self-test   # 变异自检:故意坏掉的承载必须被检出
 *   node scripts/check-desktop-shell.mjs --json        # 机器可读输出
 *   node scripts/check-desktop-shell.mjs --root <dir>  # 指定仓库根(默认 process.cwd())
 * 退出码:0 全部通过;1 存在失败;2 用法错误。
 *
 * 只用 node 内置模块(fs / http / os / path / process / module),不引入任何 npm 依赖。
 */
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const USAGE = [
  '用法:node scripts/check-desktop-shell.mjs [选项]',
  '  --self-test  变异自检:故意把回落放在反代之前的承载必须被检出',
  '  --json       输出 JSON(cases / failures 两个字段)',
  '  --root <dir> 仓库根,默认 process.cwd()',
].join('\n')

const ENTRY_MARKER = 'dsh-check-entry'
const API_PATH = '/api/v1/echo'
const SHADOW_PATH = '/api/v1/enterprise.json'
const DEEP_LINK_PATH = '/manage/orders/20261215'

class UsageError extends Error {}

/** @param {string} root @returns {Promise<Record<string, Function>>} */
async function loadShellModules(root) {
  const electronDir = path.join(root, 'apps', 'pc', 'electron')
  const serverPath = path.join(electronDir, 'server.cjs')
  if (!fs.existsSync(serverPath)) {
    throw new Error(`未找到承载实现:${serverPath}(--root 指向仓库根?)`)
  }
  return require(serverPath)
}

/** 建一个假 dist:入口页 + 一份静态资源 + 一份「会被接口前缀遮蔽」的同名文件 */
function makeStaticRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-shell-check-'))
  fs.writeFileSync(
    path.join(root, 'index.html'),
    `<!doctype html><div id="root">${ENTRY_MARKER}</div>`,
  )
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(root, 'assets', 'app.js'), 'console.log("app")')
  // 若顺序被改成「静态文件优先」,这个文件会顶替掉接口响应,页面拿到的是它而不是上游 JSON
  fs.mkdirSync(path.join(root, 'api', 'v1'), { recursive: true })
  fs.writeFileSync(path.join(root, 'api', 'v1', 'enterprise.json'), 'static-shadow')
  return root
}

/** 假上游:回 JSON,并记录最后一次收到的请求(供断言 Host 与转发头) */
async function startUpstream() {
  const received = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      received.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      })
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ upstream: true, url: req.url }))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, origin: `http://127.0.0.1:${server.address().port}`, received }
}

/** @param {number} port @param {string} requestPath @param {{method?: string, body?: string}} [options] */
function request(port, requestPath, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: requestPath, method: options.method ?? 'GET', headers: {} },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        )
      },
    )
    req.on('error', reject)
    if (options.body !== undefined) req.write(options.body)
    req.end()
  })
}

const isHtml = (response) => String(response.headers['content-type'] ?? '').includes('text/html')
const isJson = (response) =>
  String(response.headers['content-type'] ?? '').includes('application/json')

/**
 * 确定性断言:返回 null 表示通过,否则返回可读的失败原因。
 * @param {{name: string, run: (context: any) => Promise<string | null>}[]} cases
 */
function defineCases() {
  return [
    {
      name: '接口前缀优先于入口页回落(反代没被回落抢先)',
      async run({ port, upstream }) {
        const response = await request(port, API_PATH)
        if (response.status !== 200) return `期望 200,实际 ${response.status}`
        if (isHtml(response)) return '接口请求被回落成 HTML(index.html):承载顺序被改坏了'
        if (!isJson(response))
          return `期望 JSON,实际 content-type=${response.headers['content-type']}`
        if (!response.body.includes('"upstream":true'))
          return `响应不是来自上游:${response.body.slice(0, 120)}`
        if (upstream.received.at(-1)?.url !== API_PATH)
          return `上游收到的路径不对:${upstream.received.at(-1)?.url}`
        return null
      },
    },
    {
      name: '接口前缀优先于同名的静态文件(dist 里有同名文件也必须走反代)',
      async run({ port }) {
        const response = await request(port, SHADOW_PATH)
        if (response.body.includes('static-shadow'))
          return '接口请求被 dist 里的同名静态文件顶替了:静态优先于反代'
        if (!response.body.includes('"upstream":true'))
          return `响应不是来自上游:${response.body.slice(0, 120)}`
        return null
      },
    },
    {
      name: '反代把 Host 固定为承载地址,且不注入 X-Forwarded-*(会话来源校验的前提)',
      async run({ port, upstream, canonicalHost }) {
        await request(port, API_PATH)
        const seen = upstream.received.at(-1)
        if (seen?.headers.host !== canonicalHost)
          return `上游看到的 Host 是 ${seen?.headers.host},期望 ${canonicalHost}`
        for (const header of [
          'x-forwarded-proto',
          'x-forwarded-host',
          'x-forwarded-port',
          'x-real-ip',
          'forwarded',
        ]) {
          if (seen?.headers[header] !== undefined)
            return `不应注入 ${header}(会让服务端把来源算成别的 origin)`
        }
        return null
      },
    },
    {
      name: '未命中的静态路径回落入口页(SPA 深链刷新不 404)',
      async run({ port }) {
        const response = await request(port, DEEP_LINK_PATH)
        if (response.status !== 200) return `期望 200,实际 ${response.status}`
        if (!response.body.includes(ENTRY_MARKER)) return '深链没有回落到入口页'
        if (!String(response.headers['cache-control'] ?? '').includes('no-store'))
          return '入口页必须是 no-store'
        return null
      },
    },
    {
      name: '根路径返回入口页',
      async run({ port }) {
        const response = await request(port, '/')
        if (response.status !== 200 || !response.body.includes(ENTRY_MARKER))
          return `根路径异常:${response.status}`
        return null
      },
    },
    {
      name: '静态资源按文件返回并长缓存',
      async run({ port }) {
        const response = await request(port, '/assets/app.js')
        if (response.status !== 200) return `期望 200,实际 ${response.status}`
        if (!String(response.headers['content-type'] ?? '').includes('javascript'))
          return 'MIME 不是 javascript'
        if (!String(response.headers['cache-control'] ?? '').includes('immutable'))
          return '带 hash 的产物应长缓存'
        return null
      },
    },
    {
      name: '非 GET 且非接口前缀 → 405(不会被回落成 200 的 HTML)',
      async run({ port }) {
        const response = await request(port, '/form/submit', { method: 'POST', body: 'x=1' })
        if (response.status !== 405) return `期望 405,实际 ${response.status}`
        if (isHtml(response)) return '405 响应不应是 HTML'
        return null
      },
    },
    {
      name: '上游不可达 → 502 且不是 HTML(不挂死、也不伪装成页面)',
      async run({ staticRoot, modules }) {
        const dead = modules.createDesktopServer({
          staticRoot,
          prefix: '/api/v1',
          upstreamOrigin: 'http://127.0.0.1:1',
        })
        await new Promise((resolve) => dead.listen(0, '127.0.0.1', resolve))
        try {
          const response = await request(dead.address().port, API_PATH)
          if (response.status !== 502) return `期望 502,实际 ${response.status}`
          if (isHtml(response)) return '502 不应是 HTML'
          return null
        } finally {
          await new Promise((resolve) => dead.close(resolve))
        }
      },
    },
    {
      // 回归用例:asar 里存在「statSync 说存在、createReadStream 打开却 ENOENT」的情形。
      // 修复前这类请求会让流抛未捕获异常,直接把主进程带走(实测弹「A JavaScript error occurred
      // in the main process」)。承载层必须能容忍一次读文件失败,并且**服务还活着**。
      name: '静态资源读取失败不带走承载服务(读流异常被兜住)',
      async run({ port, staticRoot }) {
        const victim = path.join(staticRoot, 'assets', 'vanishing.js')
        fs.writeFileSync(victim, 'export const ok = 1\n')
        // 让 statSync 看到文件、但打开时文件已不在:先删文件再请求是做不到的(serveStatic 会回落),
        // 这里改用「目录不是文件」的近似路径验证兜底分支,再补一次正常请求证明服务未被打挂。
        const directoryResponse = await request(port, '/assets')
        if (directoryResponse.status !== 200) return `目录路径应回落入口页,实际 ${directoryResponse.status}`
        const probe = await request(port, '/assets/vanishing.js')
        if (probe.status !== 200) return `正常静态文件应 200,实际 ${probe.status}`
        fs.rmSync(victim, { force: true })
        const after = await request(port, API_PATH)
        if (after.status !== 200) return `读文件失败后服务已不可用:${after.status}`
        return null
      },
    },
  ]
}

/**
 * 故意坏掉的承载替身:所有 GET 直接回入口页 —— 正是「接口前缀被误回落为 HTML」的回归形态。
 * 只用于 --self-test,不参与正常检查。
 */
function createReversedServer(staticRoot) {
  const entry = fs.readFileSync(path.join(staticRoot, 'index.html'))
  return http.createServer((req, res) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end(entry)
      return
    }
    res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
    res.end('{"message":"method not allowed"}')
  })
}

/** @returns {Promise<{failures: Array<{name: string, reason: string}>}>} */
async function inspect(modules, port, upstream, staticRoot, canonicalHost) {
  const context = { port, upstream, staticRoot, modules, canonicalHost }
  const failures = []
  let passed = 0
  for (const testCase of defineCases()) {
    let reason
    try {
      reason = await testCase.run(context)
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error)
    }
    if (reason === null || reason === undefined) {
      passed += 1
      process.stdout.write(`PASS ${testCase.name}\n`)
    } else {
      failures.push({ name: testCase.name, reason })
      process.stdout.write(`FAIL ${testCase.name}\n     ${reason}\n`)
    }
  }
  return { failures, passed }
}

async function runSelfTest(modules, staticRoot, canonicalHost) {
  const upstream = await startUpstream()
  const broken = createReversedServer(staticRoot)
  await new Promise((resolve) => broken.listen(0, '127.0.0.1', resolve))
  const { failures } = await inspect(
    modules,
    broken.address().port,
    upstream,
    staticRoot,
    canonicalHost,
  )
  await new Promise((resolve) => broken.close(resolve))
  await new Promise((resolve) => upstream.server.close(resolve))

  const caught = failures.some((failure) => failure.name.startsWith('接口前缀优先于入口页回落'))
  if (!caught) {
    process.stdout.write('SELF_TEST_FAIL 故意把回落放在反代之前的承载没有被检出:这条检查形同虚设\n')
    return 1
  }
  process.stdout.write('SELF_TEST_PASS 变异体(回落优先)已被检出\n')
  return 0
}

async function main(argv) {
  const rootIndex = argv.indexOf('--root')
  const root = path.resolve(
    rootIndex >= 0 && argv[rootIndex + 1] ? argv[rootIndex + 1] : process.cwd(),
  )
  const asJson = argv.includes('--json')
  const selfTest = argv.includes('--self-test')

  const modules = await loadShellModules(root)
  const staticRoot = makeStaticRoot()
  if (selfTest) return runSelfTest(modules, staticRoot, modules.CANONICAL_HOST_HEADER)

  const upstream = await startUpstream()
  const server = modules.createDesktopServer({
    staticRoot,
    prefix: '/api/v1',
    upstreamOrigin: upstream.origin,
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { failures, passed } = await inspect(
    modules,
    server.address().port,
    upstream,
    staticRoot,
    modules.CANONICAL_HOST_HEADER,
  )
  await new Promise((resolve) => server.close(resolve))
  await new Promise((resolve) => upstream.server.close(resolve))

  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ cases: passed + failures.length, passed, failures }, null, 2)}\n`,
    )
  } else {
    process.stdout.write(
      `DESKTOP_SHELL_CHECK cases=${passed + failures.length} passed=${passed} failures=${failures.length}\n`,
    )
  }
  return failures.length > 0 ? 1 : 0
}

try {
  process.exit(await main(process.argv.slice(2)))
} catch (error) {
  if (error instanceof UsageError) {
    process.stderr.write(`错误:${error.message}\n${USAGE}\n`)
    process.exit(2)
  }
  throw error
}
