'use strict'

/**
 * 主进程日志落盘(openspec/changes/add-electron-desktop-packaging 任务 3.5、spec「启动失败可读兜底与本地日志」)。
 *
 * 为什么必须有文件日志
 *   桌面客户端双击启动时没有可见的控制台,打包后 `console.log` 等于没有。启动失败、承载端口
 *   监听失败、反代失败这三类事件如果只写 stdout,用户看到的就是「打不开」,而排查所需的
 *   「失败阶段 + 原因」全部丢失。所以统一写到 `app.getPath('userData')/logs/main.log`,
 *   错误对话框里把这个路径交给用户。
 *
 * 口径
 *   - 行格式:`[ISO 时间] LEVEL 内容`,UTF-8,追加写;方便 `Get-Content -Tail 50` 直接看。
 *   - 超过 5 MB 轮转一次为 `main.log.1`(只留一份旧文件),避免长期运行把磁盘写满。
 *   - 写盘失败不抛:日志是诊断手段,不能因为日志盘满把应用一起拖挂;此时退回 console。
 *   - **敏感信息由调用方保证不打**:本文件不做关键词脱敏,调用方只记录方法/路径/目标地址/原因,
 *     不记录 Cookie、Authorization、请求体(见 server.cjs 与 main.cjs 的日志语句)。
 */

const fs = require('node:fs')
const path = require('node:path')

/** 单文件上限:超过即轮转 */
const MAX_BYTES = 5 * 1024 * 1024

/** 日志文件名 */
const LOG_FILE_NAME = 'main.log'

/**
 * 日志文件的绝对路径。
 * @param {string} userDataDir `app.getPath('userData')`
 * @returns {string}
 */
function resolveLogPath(userDataDir) {
  return path.join(userDataDir, 'logs', LOG_FILE_NAME)
}

/**
 * 超过上限时轮转成 `main.log.1`(覆盖旧的那一份)。
 * @param {string} logFilePath
 */
function rotateIfNeeded(logFilePath) {
  try {
    if (fs.statSync(logFilePath).size <= MAX_BYTES) return
    fs.renameSync(logFilePath, `${logFilePath}.1`)
  } catch {
    // 文件不存在 / 上一次轮转失败:都不影响继续写
  }
}

/**
 * 创建文件日志器。
 * @param {string} logFilePath 绝对路径(由 `resolveLogPath(userDataDir)` 得到)
 * @param {{ mirrorToConsole?: boolean }} [options]
 * @returns {{
 *   path: string,
 *   info: (message: string) => void,
 *   warn: (message: string) => void,
 *   error: (message: string) => void
 * }}
 */
function createFileLogger(logFilePath, options = {}) {
  const { mirrorToConsole = true } = options

  try {
    fs.mkdirSync(path.dirname(logFilePath), { recursive: true })
  } catch {
    // 目录建不出来时仍返回可用的 logger:写盘失败会落到 console
  }
  rotateIfNeeded(logFilePath)

  const write = (level, message) => {
    const line = `[${new Date().toISOString()}] ${level} ${message}\n`
    try {
      fs.appendFileSync(logFilePath, line, 'utf8')
    } catch {
      // 写不进去就只走 console(见文件头:日志不能反过来把应用拖挂)
    }
    if (!mirrorToConsole) return
    const text = line.trimEnd()
    if (level === 'ERROR') console.error(text)
    else console.log(text)
  }

  return {
    path: logFilePath,
    info: (message) => write('INFO', message),
    warn: (message) => write('WARN', message),
    error: (message) => write('ERROR', message),
  }
}

module.exports = {
  LOG_FILE_NAME,
  MAX_BYTES,
  createFileLogger,
  resolveLogPath,
}

// 允许纯 node 直接查看本模块导出的路径规则(任务 3.5 的验证不依赖 electron)
if (require.main === module) {
  const userDataDir = process.argv[2]
  if (!userDataDir) {
    console.error('用法:node apps/pc/electron/logger.cjs <userData 目录>')
    process.exitCode = 2
  } else {
    console.log(resolveLogPath(userDataDir))
  }
}
