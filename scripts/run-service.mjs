#!/usr/bin/env node
/**
 * 单服务启动器（变更 add-service-launch 任务 2.1~2.3）。
 *
 * 职责只有三件：
 * 1. **前置校验**：本服务的必需环境变量缺项时一次性列全并退出，不打印任何变量取值；
 * 2. **缺产物提示**：jar 不存在时给出「先构建」的命令，而不是抛 ENOENT；
 * 3. **拉起进程**：以 `java -jar <jar>` 启动，stdio 直接继承（日志原样进终端）。
 *
 * 不做的事：不读 .env、不猜默认密码、不代填密钥——这些由调用方显式注入，
 * 因为「启动成功」必须能证明用的是哪套依赖（见 docs/standards/06）。
 *
 * 用法：
 *   node scripts/run-service.mjs <service>            启动
 *   node scripts/run-service.mjs <service> --dry-run  只做校验并打印将执行的命令
 */

import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 各服务的产物、端口与必需环境变量（端口与 `docs/联调口径/env.md` E-09 一致） */
const SERVICES = {
  gateway: {
    jar: 'services/gateway/target/gateway-0.1.0-SNAPSHOT.jar',
    port: 8081,
    required: ['GATEWAY_JWT_SECRET'],
    note: '网关的 jwt-secret 在 REDIS 模式下为空即 fail-fast，必须注入 HS256 密钥',
  },
  prod: {
    jar: 'services/prod/target/prod-0.1.0-SNAPSHOT.jar',
    port: 8086,
    required: ['PROD_DB_URL', 'PROD_DB_PASSWORD'],
    note: 'MySQL 与 Redis 均可由 infra/docker-compose.yml 提供（MySQL 映射 3307）',
  },
  trade: {
    jar: 'services/trade/target/trade-0.1.0-SNAPSHOT.jar',
    port: 8087,
    required: ['TRADE_DB_URL', 'TRADE_DB_PASSWORD', 'TRADE_REDIS_URI'],
    note: '幂等键与秒杀凭证核销依赖 Redis；缺少时相关写操作不可用',
  },
  profile: {
    jar: 'services/profile/target/profile-0.1.0-SNAPSHOT.jar',
    port: 8088,
    required: ['PROFILE_DB_URL', 'PROFILE_DB_PASSWORD', 'PROFILE_CRYPTO_KEY'],
    note: '画像标签加密依赖 PROFILE_CRYPTO_KEY（AES-256-GCM）',
  },
  delivery: {
    jar: 'services/delivery/target/delivery-0.1.0-SNAPSHOT.jar',
    port: 8084,
    required: ['DELIVERY_DB_URL', 'DELIVERY_DB_PASSWORD'],
    note: '本服务当前为骨架（仅健康检查级入口），实时位置链路尚未实现',
  },
  acc: {
    jar: 'services/acc/target/acc-0.1.0-SNAPSHOT.jar',
    port: 8080,
    required: [],
    note: '数据源为占位实现（真实 DataSource 由部署注入）；未配 ACC_REDIS_HOST 时回退进程内 Redis',
  },
  cred: {
    jar: 'services/cred/target/cred-0.1.0-SNAPSHOT.jar',
    port: 8085,
    required: ['CRED_HMAC_KEY', 'CRED_CRYPTO_KEY'],
    note: '密钥必须是 32 字节 Base64（HMAC-SHA256 / AES-256），缺失即 fail-closed；数据源默认 3307 的 cred 库',
  },
}

const usage = () => {
  console.error('用法: node scripts/run-service.mjs <service> [--dry-run]')
  console.error(`可用服务: ${Object.keys(SERVICES).join('、')}`)
}

const main = () => {
  const [, , serviceName, ...flags] = process.argv
  if (!serviceName) {
    usage()
    process.exit(2)
  }
  const spec = SERVICES[serviceName]
  if (!spec) {
    console.error(`未知服务: ${serviceName}`)
    usage()
    process.exit(2)
  }
  const dryRun = flags.includes('--dry-run')

  if (spec.notRunnable) {
    console.error(`[${serviceName}] 暂不可启动：${spec.notRunnable}`)
    process.exit(1)
  }

  const jarPath = path.join(repoRoot, spec.jar)
  if (!existsSync(jarPath)) {
    console.error(`[${serviceName}] 找不到可执行包: ${spec.jar}`)
    console.error('先构建：mvn -o -q -DskipTests package')
    process.exit(1)
  }

  const missing = spec.required.filter((name) => {
    const value = process.env[name]
    return value === undefined || value.trim() === ''
  })
  if (missing.length > 0) {
    console.error(`[${serviceName}] 缺少必需环境变量（${missing.length} 项）：`)
    for (const name of missing) console.error(`  - ${name}`)
    console.error('取值口径见 docs/联调口径/env.md；本脚本不打印变量取值。')
    process.exit(1)
  }

  const port = process.env.SERVER_PORT ?? String(spec.port ?? '')
  if (dryRun) {
    console.log(`[${serviceName}] dry-run：前置校验通过`)
    console.log(`  命令: java -jar ${spec.jar}`)
    console.log(`  端口: ${port || '(未指定)'}`)
    console.log(`  已注入: ${spec.required.join('、') || '(无需)'}`)
    if (spec.note) console.log(`  备注: ${spec.note}`)
    return
  }

  console.log(`[${serviceName}] 启动中，端口 ${port || '(默认)'}；Ctrl+C 结束`)
  const child = spawn('java', ['-jar', jarPath], { stdio: 'inherit' })
  child.on('exit', (code, signal) => {
    if (signal) {
      console.error(`[${serviceName}] 被信号终止: ${signal}`)
      process.exit(1)
    }
    process.exit(code ?? 0)
  })
  child.on('error', (error) => {
    console.error(`[${serviceName}] 启动失败: ${error.message}`)
    process.exit(1)
  })
}

main()