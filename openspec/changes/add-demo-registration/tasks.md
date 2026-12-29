# Tasks

## 1. 演示实名通道替身与编排

- [x] 1.1 新增零依赖 Node 演示实名替身脚本（`POST /realname/authorize` 受理后按 ACC 回调契约签名回传 `/acc/realname/callback`；`GET /realname/result/{bizId}`；环境变量 `ACC_BASE_URL`、`ACC_INTERNAL_TOKEN`、`ACC_CALLBACK_SECRET`、`PORT`；启动日志标注「仅本地演示、非生产」）。验证：`node --check` 通过，脚本自测/本地起后 authorize 返回 200 且回调能被 ACC 接受
- [x] 1.2 `infra/docker-compose.handover.yml` 增加 `realname-demo` 服务与 healthcheck，ACC 增 `ACC_CHANNEL_REALNAME_BASE_URL` 指向替身；`docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover config -q` 通过。验证：`config -q` exit 0，服务清单/健康检查数实测并记入文档
- [x] 1.3 `infra/.env.handover.example` 如需新增变量，补注释与演示占位值（不得写入真实密钥）
- [x] 1.4 06 本机演示启动包：`scripts/handover/start-demo.mjs` 起替身（localhost:9999）、`stop-demo.mjs` 回收；同步到 `成果/06-启动包/`；`scripts/handover/README.md` 与 `成果/06-启动包/README.md` 说明替身仅演示
- [x] 1.5 API 级链路验证：演示栈子集（mysql、redis、acc、gateway、realname-demo 等）上，全新手机号「取验证码 → verify → POST /api/v1/acc/register →（替身自动回调）→ GET /acc/realname/status = REALNAMED 带 accountId → POST /acc/auth/login 成功」；重复注册幂等；既有种子账号登录正常。验证：curl/脚本输出与退出码留档

## 2. 前端注册入口与流程

- [x] 2.1 登录页增加「注册」入口与注册表单（同页切换；手机号 11 位校验 + 图形验证码取图/换图/verify；角色固定 CONSUMER；调用 `POST /api/v1/acc/register`）。验证：单测覆盖取图、校验失败、提交成功、失败路径
- [x] 2.2 「实名认证中」轮询 `GET /acc/realname/status?bizId=`，`REALNAMED` → 「注册成功」并回登录（手机号预填）；`SUSPENDED`/错误/超时 → 提示 + 重试。验证：单测覆盖成功/失败/超时
- [x] 2.3 单测与门禁：新增/更新注册逻辑与页面 spec；`pnpm lint`、`pnpm typecheck`、`pnpm test` 通过（既有偶发失败如实记录）
- [x] 2.4 重建单文件 H5：`pnpm --filter @minsheng/miniprogram build:h5` → 复制到 `成果/06-启动包/h5/index.html`；记录新字节数与 SHA-256，并确认产物内包含注册入口与 `/acc/register` 调用

## 3. 文档与交付物

- [x] 3.1 `成果/09-源码下载与Docker运行.md`：补「注册演示」步骤、常驻容器/healthcheck 数量变化、演示实名替身仅本地演示说明、未实测项
- [x] 3.2 `成果/10-老师电脑部署指南.md`：同步容器数量与注册演示步骤（给老师照着做）
- [x] 3.3 `成果/README.md` 与 `scripts/build-handover-package.mjs` 模板、根 `README.md`、`成果/06-启动包/README.md`：H5 新字节/SHA、含注册说明、容器数量
- [x] 3.4 验证证据留档（注册→回调→登录的 curl 输出、H5 产物检查结果、如无法做浏览器点击则写明等价验证方式）

## 4. 验证与收尾

- [x] 4.1 校验：`node scripts/check-doc-consistency.mjs` PASS、`openspec validate --all --strict` 通过、`pnpm lint` 通过、根 `pnpm test` 通过（267 文件 / 3447 用例）；根 `pnpm typecheck` 通过（`apps/pc` 既有的 16 处 `number`→`string` 错误已在提交 `67ae266` 按契约修复）；小程序 typecheck 通过
- [x] 4.2 收尾：停栈、停容器、退 Docker，端口释放，内存实测；临时文件清理；旧数据未动（哈希/校验）
- [x] 4.3 未测项如实写明（微信真机、Linux/macOS 等）；不 commit/push（由 PM 提交）
