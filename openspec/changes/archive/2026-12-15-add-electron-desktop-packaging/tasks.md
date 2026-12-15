# Tasks

## 1. 本地承载与主进程（P0）

- [x] 1.1 新建 `apps/pc/electron/config.cjs`：从 `app.getPath('userData')/config.json` 读取 `apiBaseUrl`，导出 `{ apiBaseUrl, origin, prefix, source }`，配置缺失或 JSON 非法时返回默认值并标记 `source: 'default'`；验证：用 `node -e` 分别构造「配置存在」「文件缺失」「JSON 非法」三种情况，输出字段与 `source` 符合预期。
- [x] 1.2 新建 `apps/pc/electron/server.cjs`：按「`/api/v1` 前缀反代 → 静态文件 → 入口页回落」的固定顺序处理请求，静态根为 `path.join(__dirname, '..', 'dist')`，反代时显式设置 `Host: 127.0.0.1:17321` 且不注入 `X-Forwarded-Proto` / `X-Forwarded-Host`；验证：`electron:preview` 起窗后 `curl -i http://127.0.0.1:17321/` 与 `curl -i http://127.0.0.1:17321/me` 均返回 200 且为 HTML，网关未启动时 `curl -i http://127.0.0.1:17321/api/v1/any` 返回 502/504 而非 HTML。
- [x] 1.3 重写 `apps/pc/electron/main.cjs`：保留 `VITE_DEV_SERVER_URL` 的 dev 分支直连 5173；打包态先启动承载再 `loadURL('http://127.0.0.1:17321/')`；加 `app.requestSingleInstanceLock()` 与 `second-instance` 聚焦；承载启动失败时弹出可读错误对话框（含失败阶段与日志位置）；验证：`electron:preview` 正常打开首页；再次执行启动命令时只保留一个进程且已有窗口被聚焦。
- [x] 1.4 在 `main.cjs` 内固定应用身份：`app.setName('民生甄选')` 并设置与 `package.json` 一致的版本读取，保证 `userData` 路径不随包名变化而漂移；验证：启动后 `%APPDATA%/民生甄选/config.json` 为被读取的路径（日志打印实际路径），改名前后路径不再变化。
- [x] 1.5 `apps/pc/package.json` 增加 `electron:preview`（`npm run build && electron .`）并在根 `package.json` 透传；验证：`pnpm --filter @minsheng/pc electron:preview` 与根脚本各执行一次均能打开窗口，且 `pnpm dev:pc:electron` 行为不变。
- [x] 1.6 新建 `docs/frontend/桌面客户端说明.md`：写清配置位置与字段、承载端口、日志位置、dev/preview/打包三条命令的差别、常见故障（端口占用、配置非法、后端未启动）；验证：按文档中的每条命令与路径逐条实跑一次，命令与路径均可用。

## 2. 打包配置与产物（P0）

- [x] 2.1 新增 `apps/pc/build/icon.ico`（256×256，多尺寸包含 16/32/48/256）；验证：读取 ico 头确认尺寸集合，且 `electron-builder` 打包时无「icon 缺失」告警。
- [x] 2.2 新增 `apps/pc/electron-builder.yml`：`appId: cn.minsheng.zhenxuan`、`productName: 民生甄选`、`asar: true`、`files: [electron/**, dist/**, package.json]`、`directories.buildResources: build`、`win.target: [nsis, portable]`、`win.icon: build/icon.ico`；验证：`npx electron-builder --dir` 产出 `win-unpacked` 且其 `resources/app.asar` 内不含 `apps/pc/src`、仓库根目录或开发期依赖。
- [x] 2.3 补齐 `apps/pc/package.json` 的打包元数据（`author` 与 `description` 复核），消掉 electron-builder 的发布者告警；验证：打包日志中不再出现 author/description 相关 warning，安装包属性页显示产品名与发布者。
- [x] 2.4 执行 `pnpm --filter @minsheng/pc electron:build` 产出安装包与免安装包；验证：输出目录同时存在 `民生甄选 Setup <version>.exe` 与 `民生甄选 <version>.exe`（portable），双击 portable 能在无开发环境依赖下启动并渲染首页。
- [x] 2.5 在 `docs/frontend/桌面客户端说明.md` 补「打包与产物」一节：出包命令、产物路径、体积量级、依赖前置（Node/pnpm 版本）；验证：清空 `dist` 后按文档命令从头出包成功一次。

## 3. 接口与会话口径（P1）

- [x] 3.1 新增 `apps/pc/.env.production` 将 `VITE_API_BASE_URL` 设为相对前缀 `/api/v1`，确认 dev 期仍走 `vite.config.ts` 代理不受影响；验证：`pnpm --filter @minsheng/pc build` 后 `grep -r "localhost:8081" apps/pc/dist/assets` 无命中，且 `pnpm dev:pc` 下接口仍经 5173 代理到达网关。
- [x] 3.2 为承载路由顺序补一条自动化检查（脚本或测试）：接口前缀优先、未命中静态文件才回落入口页；验证：新增检查在「接口前缀被误回落为 HTML」时失败，在正确实现下通过。
- [x] 3.3 实测会话凭据在回环地址下可落地：登录后调用续期接口、重启进程后再取当前用户；验证：登录后 `refresh` 返回 200 且 Cookie 在 Application 面板可见（HttpOnly、Path 符合），重启后仍可进入主角色工作台；若不成立，改用服务端既有 `acc.session.cookie-secure=false` 后复测并在文档记录该环境结论（不改服务端代码）。
  - 已完成的实测（2026-12-15，打包态 `win-unpacked` + 替身 ACC）：`refresh` 200；Cookie 落盘为 `refresh_token`、`path=/api/v1/acc/auth`、`secure=1`、`httponly=1`、`persistent=1`（说明 `http://127.0.0.1` 下 `Secure` Cookie **被接受，无需 `cookie-secure=false` 降级**）；正常退出重启后 Cookie 仍在，`refresh` 200、`/me` 200。
  - **复验通过（2026-12-15，渲染层引导由 `add-desktop-session-bootstrap` 补齐后）**：上一轮的唯一缺口是「重启后页面停在 `/auth/login`」，根因是渲染层缺少启动静默续期；该能力已由 `add-desktop-session-bootstrap` 落地（`SessionGate` + `apps/pc/src/lib/sessionBootstrap.ts`），本变更的承载层与 Cookie 结论未变。复验证据：登录 → 正常退出 → 重启后 `refresh` 恰 1 次（旧票轮换成新票）→ 直接落在 `/workspace`（经营端主角色），无登录页闪动；同一台机上「服务端判失效」与「浏览器直开」两条反例也各按预期落到登录页。详见 `docs/frontend/桌面客户端说明.md` §5.2。
- [x] 3.4 启动失败兜底三例：配置文件非法、端口被占用、`dist/index.html` 缺失；验证：三种情况各自弹出可读错误提示而非空白窗口，提示中含失败阶段与日志路径，退出码非 0。
- [x] 3.5 日志落盘：主进程日志写入 `userData/logs/main.log`，覆盖启动、承载监听、反代失败三类事件；验证：关掉网关制造一次反代失败后，日志中出现该请求的失败记录与目标地址（敏感头不打日志）。
- [x] 3.6 在 `docs/frontend/桌面客户端说明.md` 补「会话与后端」一节：配置切换步骤、会话持久性结论、`cookie-secure` 降级条件与影响；验证：按文档切换一次后端地址（改 config.json → 重启），接口指向新地址且无需重新打包。

## 4. 渲染层安全策略（P1）

- [x] 4.1 在 `apps/pc/index.html` 补 `Content-Security-Policy` meta：`default-src 'self'`、`script-src 'self'`、`style-src 'self' 'unsafe-inline'`、`img-src 'self' data: blob:`、`font-src 'self' data:`、`connect-src 'self'`；验证：`electron:preview` 下 DevTools Console 无 CSP 违规报错，列表页与表单页各打开一个确认 antd 样式与交互正常。
- [x] 4.2 校验策略确实生效：临时插入一条外链 `script` 与一条外链 `img`，确认被拦截；移除后恢复；验证：拦截时 Console 出现 CSP 拒绝记录，业务页面功能不受影响。
- [x] 4.3 在 `docs/frontend/桌面客户端说明.md` 补「安全策略」一节，明确 `style-src 'unsafe-inline'` 的唯一放宽理由与禁止扩散到 `script-src` 的约束；验证：文档中给出的 CSP 字符串与 `index.html` 实际内容逐字一致。

## 5. 交付验收（integration）

- [x] 5.1 执行五连冒烟并留证：双击启动、首页渲染、登录成功、重启后会话保持、非首页深链刷新不 404；验证：五项逐条记录现象与截图/命令输出，任一失败即回到对应任务组修复，不以「基本可用」结项。
  - 已通过 4/5（2026-12-15，`apps/pc/release/民生甄选 0.1.0.exe` 便携版，CDP 取证）：双击启动（进程存活、承载 17321 监听）、首页渲染（`title=民生甄选 · PC 端`、`#root` 有内容、DOM 无空白）、登录成功（替身 ACC 下 5/5 会话检查通过）、非首页深链刷新不 404（`/manage/org`、`/me` 均渲染入口页）。
  - **第 4 条复验通过（2026-12-15）**：上一轮卡住的第 4 条「重启后会话保持」在 `add-desktop-session-bootstrap` 落地后复跑，重启直达 `/workspace` 且全程未出现登录页（首次引导态为无文案骨架，已按 design D7 去掉闪动）。五连 5/5 通过，`add-desktop-session-bootstrap` 的 5.1 与此同步回勾。
- [x] 5.2 校验交付产物范围与说明：解包检查 `app.asar` 内容清单，确认无源码仓库与开发依赖；确认安装包附带 `docs/frontend/桌面客户端说明.md` 所述「未签名、需手动更新」声明；验证：内容清单与声明均可直接查看，缺一即判不可交付。

## Workflow follow-up

- 全部任务勾选且 `openspec validate add-electron-desktop-packaging --strict` 通过后，按项目规范归档本变更（归档时把 delta 合入主 spec，并把主 spec 的英文一级标题改为中文）。
- 在 `AI_DEV_LOG/` 当日文件记录收口结论：产出物（安装包/免安装包路径）、五连冒烟证据、未完成项（签名与自动更新转 P2 后续变更）。

## 遗留登记（2026-12-15 用户裁决）

- **裁决**：3.3 / 5.1 卡在「渲染层没有启动静默换票」，需改 `apps/pc/src` 与 `packages/api-client`，与本变更「渲染层零改动」的边界冲突 → **另立一个渲染层变更补齐，本变更不扩范围**。
- **本变更状态（更新于 2026-12-15）**：22/22 已勾选，3.3 / 5.1 已由 `add-desktop-session-bootstrap` 补齐并复验通过，`openspec validate add-electron-desktop-packaging --strict` 通过 → 具备归档条件，待用户确认后归档（归档时把 delta 合入主 spec 并把英文一级标题改为中文）。
- **新变更建议范围**（供提案时沿用）：客户端启动时若本地持有可用的 `refresh_token`，先静默调 `/acc/auth/refresh` 恢复会话，再按主角色落地工作台；换票失败则停留登录页并清掉失效凭据。需覆盖「有票成功」「无票」「票失效」三条路径的单测，并复跑五连冒烟。
