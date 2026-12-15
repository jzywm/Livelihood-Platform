'use strict'

/**
 * Electron 主进程(openspec/changes/add-electron-desktop-packaging 任务 1.3 / 1.4 / 3.4 / 3.5)。
 *
 * 三种运行形态(靠命令行与打包态区分,互不影响):
 *   1. **dev**(`pnpm dev:pc:electron`,未打包且无 `--preview`):直连 Vite 5173。
 *      另外支持标准的 `VITE_DEV_SERVER_URL` 环境变量(优先级最高),便于外部脚本指定 dev server。
 *   2. **preview**(`electron . --preview`,`npm run build` 之后):走**打包态同一条路径** ——
 *      起本地承载 → `loadURL(http://127.0.0.1:17321/)`。这是 P0 的主要调试入口:
 *      不开安装包也能验证「双击后到底能不能跑」。
 *   3. **打包态**(`app.isPackaged`):同 preview。
 *
 * 为什么不用 `loadFile`(原实现的打包分支)
 *   `file://` 会让 BrowserRouter 的 pathname 变成 dist 绝对路径(整棵路由树不匹配 → 白屏)、
 *   Origin 变成 `null`(ACC 的会话来源校验判跨源 → 401)、`SameSite=Lax` 的 Cookie 不随请求发送、
 *   相对接口基址打到 `file://` 上。四个故障同根,所以打包态必须走回环 http 承载(server.cjs)。
 *
 * 失败口径
 *   - **硬失败**(入口资源缺失、承载端口被占用、承载启动异常):弹可读对话框(失败阶段 +
 *     原因 + 日志路径)后 `app.exit(1)`,不留空白窗口。
 *   - **配置不可用**(缺失 / JSON 非法 / apiBaseUrl 不可解析):按 spec「以可读提示说明,
 *     并允许以本地演示能力继续运行」—— 弹提示后**继续启动**,使用默认网关地址。
 *     (tasks.md 3.4 把「配置文件非法」也列进了「退出码非 0」,与 spec 冲突;这里以 spec 为准,
 *     理由见交付说明「会话与后端」一节。)
 *   - 自动化验证需要关掉模态对话框时,设 `MINSHENG_DESKTOP_SKIP_DIALOG=1`:
 *     对话框被跳过,但日志、退出码与提示文本一字不差。
 */

const { app, BrowserWindow, dialog, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const { RENDERER_API_PREFIX, loadConfig } = require('./config.cjs')
const { createFileLogger, resolveLogPath } = require('./logger.cjs')
const {
  DESKTOP_HOST,
  DESKTOP_PORT,
  ENTRY_FILE_NAME,
  createDesktopServer,
  resolveStaticRoot,
  startDesktopServer,
} = require('./server.cjs')

/** 应用身份:必须与打包配置的 productName 一致,userData 目录才不会随包名漂移 */
const APP_NAME = '民生甄选'

/** Windows 应用用户模型 ID:任务栏分组与通知归属(与 electron-builder.yml 的 appId 同源) */
const APP_USER_MODEL_ID = 'cn.minsheng.zhenxuan'

const PREVIEW_FLAG = '--preview'
/**
 * dev 直连地址必须写 `localhost` 而不是 `127.0.0.1`:
 * Vite 未指定 `server.host` 时按 Node 的 `localhost` 解析结果绑定,Windows 上常解析成 `::1`,
 * 此时 `127.0.0.1:5173` 是连不上的(ERR_CONNECTION_REFUSED)。`localhost` 在两种绑定下都能连。
 */
const DEFAULT_DEV_SERVER_URL = 'http://localhost:5173'
const DESKTOP_URL = `http://${DESKTOP_HOST}:${DESKTOP_PORT}/`
const SKIP_DIALOG_ENV = 'MINSHENG_DESKTOP_SKIP_DIALOG'

/** 与 package.json 一致的版本号(打包产物里的版本来自同一份 package.json) */
const PACKAGE_VERSION = (() => {
  try {
    const parsed = require('../package.json')
    return typeof parsed.version === 'string' ? parsed.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

/** @type {BrowserWindow | null} */
let mainWindow = null
/** @type {import('node:http').Server | null} */
let desktopServer = null

// app.setName 必须在任何 getPath('userData') 之前调用:userData 目录由应用名决定,
// dev(`electron .`)下默认名是包名 `@minsheng/pc`,打包态是 productName,不固定就会两头不一致。
app.setName(APP_NAME)
app.setAppUserModelId(APP_USER_MODEL_ID)

/** 命令行是否带某个开关 */
function hasFlag(flag) {
  return process.argv.slice(1).some((argument) => argument === flag || argument.startsWith(`${flag}=`))
}

/** 是否跳过模态对话框(仅自动化验证使用,见文件头) */
function shouldSkipDialog() {
  return process.env[SKIP_DIALOG_ENV] === '1'
}

/**
 * 解析 dev server 地址。
 * @returns {string | null} 非 null 表示「dev 直连」,不启动本地承载
 */
function resolveDevServerUrl() {
  const fromEnv = (process.env.VITE_DEV_SERVER_URL ?? '').trim()
  if (fromEnv !== '') return fromEnv
  if (app.isPackaged) return null // 打包态永远走本地承载
  if (hasFlag(PREVIEW_FLAG)) return null // electron . --preview = 走预演承载
  return DEFAULT_DEV_SERVER_URL
}

/**
 * 弹硬失败对话框(可用 MINSHENG_DESKTOP_SKIP_DIALOG=1 跳过)。
 * @param {string} title
 * @param {string} content
 */
function showFailureDialog(title, content) {
  if (shouldSkipDialog()) {
    console.error(`[${title}] ${content}`)
    return
  }
  dialog.showErrorBox(title, content)
}

/**
 * 硬失败:写日志 → 弹可读提示 → 退出码 1。
 * @param {{ error: (message: string) => void, path: string }} logger
 * @param {string} stage 失败阶段(用户能据此判断改哪里)
 * @param {string} message 原因
 * @param {string} hint 下一步建议
 */
function failStartup(logger, stage, message, hint) {
  const summary = `${stage}失败:${message}`
  logger.error(summary)
  showFailureDialog(
    `${APP_NAME}启动失败`,
    `${summary}\n\n失败阶段:${stage}\n日志位置:${logger.path}\n\n${hint}`,
  )
  app.exit(1)
}

/**
 * 非致命提示(配置不可用但按默认地址继续运行)。
 * @param {string} title
 * @param {string} content
 */
async function showWarningDialog(title, content) {
  if (shouldSkipDialog()) {
    console.warn(`[${title}] ${content}`)
    return
  }
  await dialog.showMessageBox({ type: 'warning', title, message: title, detail: content, buttons: ['继续'] })
}

/**
 * 创建主窗口。
 * @param {string} targetUrl
 * @param {{ openDevTools?: boolean, logger?: { error: (message: string) => void } }} [options]
 */
function createWindow(targetUrl, options = {}) {
  if (mainWindow !== null && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    return mainWindow
  }

  const { openDevTools = false, logger } = options

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 720,
    show: false, // ready-to-show 之后再显示,避免「先白屏后出内容」
    backgroundColor: '#ffffff',
    title: APP_NAME,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  })
  mainWindow = win

  win.once('ready-to-show', () => win.show())
  win.on('closed', () => {
    mainWindow = null
  })

  // 页面加载失败不能留空白窗口:给出地址与错误码,并指向日志(任务 3.4 的口径)
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3) return // ERR_ABORTED:正常导航抢占,不是故障
    const message = `页面加载失败(${errorCode} ${errorDescription}):${validatedURL}`
    logger?.error(message)
    showFailureDialog(`${APP_NAME}页面加载失败`, `${message}\n\n日志位置:${logger?.path ?? '(未初始化)'}`)
  })

  // 外部链接交给系统浏览器,不在应用内开新窗口
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  void win.loadURL(targetUrl)
  if (openDevTools) win.webContents.openDevTools({ mode: 'detach' })
  return win
}

/**
 * 启动流程:定身份 → 记日志 → 分流 dev/承载 → 校验资源 → 监听 → 开窗。
 */
async function bootstrap() {
  const userDataDir = app.getPath('userData')
  const logger = createFileLogger(resolveLogPath(userDataDir))

  logger.info(
    `启动 ${APP_NAME} ${PACKAGE_VERSION}(打包态 ${String(app.isPackaged)};Electron ${process.versions.electron})`,
  )
  logger.info(`userData:${userDataDir}`)
  if (app.getVersion() !== PACKAGE_VERSION) {
    logger.warn(`版本不一致:app.getVersion()=${app.getVersion()},package.json=${PACKAGE_VERSION}`)
  }

  const devServerUrl = resolveDevServerUrl()
  if (devServerUrl !== null) {
    logger.info(`开发模式:直接载入 ${devServerUrl}(不启动本地承载)`)
    createWindow(devServerUrl, { openDevTools: !app.isPackaged, logger })
    return
  }

  // ---- 运行时配置 ----
  const config = loadConfig(userDataDir)
  if (config.problem === null) {
    logger.info(`运行时配置:${config.apiBaseUrl}(来源 ${config.configPath})`)
  } else {
    logger.warn(`运行时配置不可用(${config.problem}):${config.detail};已回落到 ${config.apiBaseUrl}`)
  }
  if (config.prefix !== RENDERER_API_PREFIX) {
    logger.warn(
      `配置前缀 ${config.prefix} 与渲染层构建期前缀 ${RENDERER_API_PREFIX} 不一致:` +
        `页面请求不会被转发。请把 apiBaseUrl 的路径段改成 ${RENDERER_API_PREFIX}。`,
    )
  }

  // ---- 入口资源校验:缺失时给可读提示,而不是开一个白窗口 ----
  const staticRoot = resolveStaticRoot()
  const entryPath = path.join(staticRoot, ENTRY_FILE_NAME)
  try {
    fs.accessSync(entryPath, fs.constants.R_OK)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    failStartup(
      logger,
      '入口资源校验',
      `未找到可读的入口资源 ${entryPath}(${reason})`,
      '开发期请先执行 `npm run build`;安装包出现该问题说明产物不完整,请重新安装。',
    )
    return
  }

  // ---- 本地承载 ----
  const server = createDesktopServer({
    staticRoot,
    prefix: config.prefix,
    upstreamOrigin: config.origin,
    logger,
  })
  try {
    await startDesktopServer(server)
    desktopServer = server
    logger.info(
      `本地承载已监听 ${DESKTOP_URL}(静态根 ${staticRoot};接口前缀 ${config.prefix} → ${config.origin})`,
    )
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
    if (code === 'EADDRINUSE') {
      failStartup(
        logger,
        '承载端口监听',
        `端口 ${DESKTOP_PORT} 已被其他进程占用`,
        `客户端不允许自动换端口(换端口会悄悄丢登录态)。请用 ` +
          `\`netstat -ano | findstr :${DESKTOP_PORT}\` 找到占用进程后结束它,或重启电脑后重试。`,
      )
    } else {
      const reason = error instanceof Error ? error.message : String(error)
      failStartup(logger, '承载端口监听', `无法监听 ${DESKTOP_HOST}:${DESKTOP_PORT}(${reason})`, '请查看上方日志定位原因。')
    }
    return
  }

  // ---- 配置不可用时给出可读提示(不阻断启动,见文件头失败口径) ----
  if (config.problem !== null) {
    await showWarningDialog(
      `${APP_NAME}:服务地址未按配置生效`,
      `${config.detail}\n\n当前使用默认服务地址:${config.apiBaseUrl}\n` +
        `配置文件:${config.configPath}\n日志位置:${logger.path}\n\n` +
        '修改配置文件后重启客户端即可生效,不需要重新安装。',
    )
  }

  createWindow(DESKTOP_URL, { logger })
}

// ---- 单实例锁:同一用户只允许一个实例(端口与登录态都绑定在唯一承载上) ----
const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    // 第二个进程只负责把已有窗口叫到前台,然后自己退出
    if (mainWindow === null || mainWindow.isDestroyed()) {
      createWindow(resolveDevServerUrl() ?? DESKTOP_URL)
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  app.whenReady().then(bootstrap).catch((error) => {
    const reason = error instanceof Error ? (error.stack ?? error.message) : String(error)
    showFailureDialog(`${APP_NAME}启动异常`, `${reason}`)
    app.exit(1)
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(resolveDevServerUrl() ?? DESKTOP_URL)
    }
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (desktopServer !== null) {
    desktopServer.close()
    desktopServer = null
  }
})
