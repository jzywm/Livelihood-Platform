# 08 商户 OCR mock 闭环方案（W144，只出方案不落地）

- 日期：2026-12-20（东八区）
- 作者：软件公司-架构师
- 状态：**只出方案，未落地**；待用户拍板（见 §6）
- 工单：W144（来源 W142 产品经理请求）；口径编号 **P-68**
- 协作：已按工单通过 `delegate_work` 委托「软件公司-后端工程师」做独立只读复核（#W145，`request_id=w144-aicore-readonly`）。**W145 回执已收到并已合并**（结论见 §8）；本文事实由架构师在 2026-12-20 17:1x–17:3x 直接核对文件/日志/进程/端口得到，W145 独立核对无实质冲突。

---

## 0. 结论摘要

1. **根因**（与 P-42 同源，不重开 P-42）：aicore 以 `provider=mock` 启动，但整条 mock 图像链路有三处断点——签发的是不可达占位域名 `https://oss.example.com/...`；aicore 内没有接收直传字节的端点；取图源 `InMemoryImageSource` 是注册表为空的进程内替身。因此两端 `uploads` 200 之后直传 DNS 失败，精确 `POST /aicore/ocr` 从未发出。即使绕过前三处，还有两处 M1 边界：脱敏检测只认 PNG tEXt 中的 `aicore_redactions` 声明；`MockOcrProvider` 只按 `imageKey+docType` 哈希造字段、不读图像字节，所得「识别结果」是 mock 模拟值。
2. **推荐选项 A**：在 aicore 内新增**本地 mock 对象存储替身**（非产品契约端点 `POST /aicore/mock-oss/{imageKey:path}`，multipart `file`；进程内随机密钥 HMAC-SHA256 + 600s 过期；仅回环可达；scoped CORS 仅放行 H5 5173 两个 origin），配一个**可写的内存图像源**（同一个实例既接收上传字节又供任务取图）。用默认关闭的配置 `AICORE_MOCK_OBJECT_STORE_BASE_URL` 控制启用，未启用时保持现有占位行为与告警不变。
3. 选项 A **不**采购/接入真实 OSS、**不**用真实云凭据、**不**关闭鉴权/限流、**不**改任何验收判据或 PRD 文字、**不**改 `apps/miniprogram` 源码、**不**改公共契约 `openapi.yaml`；仅重启 aicore。mock 闭环即使走通，台账 F4/G-1「真实 OSS 未接入」仍开，报告与证据必须标注「mock 通道 + 本地替身对象存储 + 带声明测试图（仅 M1 机制）」。
4. 工作量估算：方案批准后约 **1–1.5 人日**（代码 + 新增/调整测试 + 完整链路证据复跑 + 文档登记；依赖安装与 aicore 重启为小时级）。最大实施风险是 `.venv` 安装 `python-multipart` 的来源是否可达（若装不上，A 在不改前端的前提下不可行，须立即上报）。
5. 需用户拍板 **D1–D7**（见 §6）；其中 D1（是否以 mock 闭环作为 4.2 08 的验收口径）与 D2（是否批准 A 的实施）是前置。

---

## 1. 根因

### 1.1 W138 现场（引用，不复写）

- 2026-12-20 4.2 八主线走查 08 商户 OCR：两端 `POST /aicore/ocr/uploads` 均 200，随后直传 `https://oss.example.com/...` DNS 失败（H5 `net::ERR_NAME_NOT_RESOLVED`；MP `getaddrinfo ENOTFOUND oss.example.com`，`ocrCalls:[]`），**精确 `POST /aicore/ocr` 两端 0 次**、无识别结果 → 硬性阻断。
- 现场证据（**本方案不复写、不覆盖**）：`docs/qa/prd34-4.2-eight-mainlines-20261220/08-merchant-ocr/`；H5 `requests-H5.json:251`（uploads 200）、`:274`（OSS 请求失败）、`:290`（OPTIONS）；MP `mp-ocr.json:34`（uploads 200）、`:46`（uploadUrl）、`:64`（`uploadFile:fail ... ENOTFOUND oss.example.com`）、`:111`（`ocrCalls:[]`）。
- 口径登记：`docs/联调口径/pending.md:107`（P-68，待确认）、`docs/联调口径/README.md:206`、`docs/联调口径/changelog.md:10`；`openspec/changes/add-handover-package-and-perf-dashboard/tasks.md:43`（08 硬性阻断、4.2 UNCHECKED，本条保持 `[ ]`）。

### 1.2 运行事实（2026-12-20 17:2x–17:36，只读）

- 端口仅回环：`netstat -ano | grep -E ':(8083)\s'` →
  `TCP 127.0.0.1:8083 0.0.0.0:0 LISTENING 1380`。
- 启动登记：`.tmp/handover-launch/state.json` 记 aicore `{pid:4072, port:8083, startedAt:2026-12-20T01:59:18.065Z, log:.tmp/handover-launch/logs/aicore.log}`；state 的 pid（4072）与监听 pid（1380）是一条启动器父/子进程链，**不是两个服务实例**。
- 启动来源：`scripts/handover/start-demo.mjs:249-269`（aicore 的 env 组装，`:251` `AICORE_ENV=dev`、`:265` `AICORE_PROVIDER=mock`）；`:415` 以 `python -m uvicorn aicore.main:app --host 127.0.0.1 --port 8083` 启动（**无 `--workers`，单进程**）。`CRED_AICORE_BASE_URL` / `PROD_AICORE_BASE_URL` / `PROFILE_AICORE_BASE_URL` 均指 `http://127.0.0.1:8083`（:207/:224/:244）。
- 配置：`services/aicore/.env` **不存在**（`test -f` → missing）；`core/config.py:262-268` 为 `env_prefix="AICORE_"`、`extra="forbid"`、`env_file=".env"`，因此新开关必须落到 `Settings` 字段，否则会被 extra=forbid 拒绝。
- 启动日志 `.tmp/handover-launch/logs/aicore.log`：
  - `:1055`（01:59:29.521574Z）INFO「任务执行器已启动…provider=mock、ocr 通道=已装配、图像源=InMemoryImageSource（进程内替身，注册表为空：真实提交会在取图处 4003）」；
  - `:1080`（05:20:03Z）WARNING「占位实现…uploadUrl 指向 https://oss.example.com…只能联调不能真实上传…真实 OSS 接入前 MUST NOT 声称『图像上传已闭环』（台账 F4 / P-42 缺口①）」。
- 结论：**「ocr 通道=已装配」只表示 provider 对象存在，不等于「上传 → 识别」链路可用**；运行实例在取图与上传两端都没有真实字节通路。

### 1.3 断点逐环（文件:行号）

| # | 环节 | 代码/运行事实 | 当前确定性结果 |
|---|------|---------------|----------------|
| 1 | 签发上传凭证 | `services/aicore/src/aicore/service/ocr_upload.py:59` `PLACEHOLDER_OSS_BASE="https://oss.example.com"`；`:134-138` `_upload_url` 仅拼接 `Expires+Signature`（`sha256(imageKey\0expires)`，**无密钥**，不可用于真实鉴权）；`:100-112` `issue_upload_ticket` 自称纯函数、无副作用。路由 `api/ocr.py:367-397`（`POST /aicore/ocr/uploads`）只调签发，不校验图像、不落库。 | 返回的 uploadUrl 是占位域名，不可上传；签名只具有形状意义。 |
| 2 | 端侧直传 | aicore 路由只有 uploads / adopt / OCR 提交等（`api/ocr.py`）；`main.py:329-348` `create_app` **未装 CORSMiddleware**；`pyproject.toml` 依赖无 `python-multipart`（`.venv` 实测未装）。endpoint 侧 `ocr-data.ts:179-189` 用 `uni.uploadFile({url: ticket.uploadUrl, name:'file'})` 直接 POST。 | 即便把域名改成本机，也没有接收字节的路由/依赖；H5 还需跨域应答（网关 CORS 只管 8081，见 `services/gateway/.../application.yml:67,70`；W138 H5 的 `OPTIONS` 见 `requests-H5.json:290`）。 |
| 3 | 取图源 | `main.py:175` `source = InMemoryImageSource()` 是**局部变量**，未挂 `app.state`；`desensitize.py:237` `InMemoryImageSource.register(...)` 没有对外登记入口；`ocr_service.py:269` 任务执行时 `source.fetch(...)`；`desensitize.py:246` 未登记抛 `image-source-missing`；`main.py:182-186` 启动 WARNING（裁定 R27，MUST NOT 删/静音）；`main.py:188-197` 把该 source 注入 `OcrTaskHandler`。 | 任何提交都在取图处失败（`4003 image-source-missing`），后台没有可写入该注册表的路径。 |
| 4 | 脱敏声明检测 | `desensitize.py:12` `DeclaredRegionDetector` 按 PNG 声明遮盖、**不是真实视觉检测**；`:69` `DECLARATION_KEY="aicore_redactions"`；`:223-226` 读 PNG tEXt；失败 fail-closed（docstring :23-33）。W138 的 `w138-license-sample.png` 实测 70B，仅 IHDR/IDAT/IEND、无 tEXt、无 `aicore_redactions`。 | 即使字节可达，普通照片/无声明图仍失败（`4003 redaction-declaration-missing`）；只有带声明的专用测试图能通过 M1 检测器。 |
| 5 | mock 识别 | `provider/mock.py:497` `model_version="mock-ocr-v1"`；`:500-530` `recognize` **只由 image_key+doc_type 的 sha256 生成字段**（:516 `_digest`）；`:91-92` 置信度下限 0.70；`:514-515` 故障时 `fields=()`、`confidence=None`（造不出「低置信有字段」）。`ocr_service.py:281` 调 `provider.recognize(...)`。 | 走通后得到的是**按对象键哈希模拟的字段**，不读图像内容；不能据此写「OCR 识别正确/准确」。 |
| 6 | mock 血缘可证性 | `ocr_service.py:465-539` `_store` 落 `ocr_result_YYYYMM` 并合并写 `ai_task.model_meta`；`:542-587` `_merge_model_meta` 保留受理期 `thresholds` 快照；`provider/results.py:118-132` 五键 `channel/provider/modelVersion/promptVersion/thresholds`；`openapi.yaml:1183-1245` 公开 `TaskResult` **无 modelMeta**；`ocr_service.py` 无 provider/model 的逐任务 INFO 日志。 | mock 血缘须用只读 SQL 查 `ai_task.model_meta`（或启动日志）证明，不能只看公开 TaskResult。 |
| 7 | 端侧成功判据 | `ocr-data.ts:179-189` `uploadCertificateFile` 的 `success: () => resolve()` **不检查 statusCode**；H5 运行库 `apps/miniprogram/node_modules/@dcloudio/uni-h5/dist/uni-h5.es.js:20586-20592` `xhr.onload` 对**任意 HTTP 状态**都 `resolve({statusCode,data})`。 | `uni.uploadFile` 的回调成功与 uploads 的 200 **不能**当识别成功的判据；必须看到精确 `/aicore/ocr` 请求、taskId、轮询 `SUCCEEDED` 与 `result.fields`。 |

### 1.4 与 P-42 的同源关系

- P-42 已落地的是「uploads 签发 + adopt + 表单到 OCR 提交的编排」；其设计明确图像源是 M1 进程内替身、真实 OSS 未接入：`openspec/changes/fix-miniprogram-page-defects/design.md:77`；`tasks.md:33` 记载 SUCCEEDED 段受 M1 图像源替身限制（真实提交 4003）、夹具验证，P-08 只记表单态已验。
- 同一事实在 `services/aicore/docs/tech.md:58,134,383,513,683,702`、`services/aicore/docs/README.md:91-92` 已登记；`docs/联调口径/README.md:164` 记 P-42「全链路受 M1 图像源替身限制，SUCCEEDED 段为夹具验证；真实提交仍 4003」。
- 因此 P-68 不是新缺陷，是 P-42 的 M1 缺口在 4.2 走查中的暴露：**对象存储与图像源替身没有接上可写入的真实字节通路**。修 P-68 只能补「mock 通道内的本机替身通路」，不能写成真实 OSS 收口；真实 OSS 接入（须替换 `ocr_upload.py` 的签发、`InMemoryImageSource` 取图、脱敏检测器三处替身，路由与契约字段不动——`tech.md:702`）仍是台账 F4/G-1 的未闭环项。
- P-68 的硬约束（`docs/联调口径/pending.md:107`）全条沿用：**MUST NOT** 写「OCR 通过」「真实云通道已验证」；MUST NOT 用外链占位图或夹具当识别结果；MUST NOT 为过点关闭鉴权/限流或改用真实云凭据；复验只走真实两端页面路径；4.2 是否列为受限项须用户同意，产品经理不得代决。

---

## 2. 方案选项

> 本节所有改动都只是**待批准后的实施范围**，本轮没有动任何源码/配置/文档/服务/数据库。

### 2.1 选项 A（推荐）：aicore 内本地 mock 对象存储替身 + 可写图像源

#### A-0 通路（mock 通道，不是真实 OSS）

```
端（H5/MP 商户 OCR 页）
  └─(JWT，经网关 8081) POST /api/v1/aicore/ocr/uploads
        └─ 网关剥离 /api/v1 → aicore POST /aicore/ocr/uploads
             签名签发 → {imageKey, uploadUrl=http://127.0.0.1:8083/aicore/mock-oss/<imageKey>?Expires=...&Signature=...}
  └─(无 token；仅本机签名 URL，multipart 字段 file)
        POST http://127.0.0.1:8083/aicore/mock-oss/<imageKey>?Expires=...&Signature=...
             校验签名/过期/大小 → 写入进程内 MockObjectStore（不落盘/不写库）
  └─(JWT，经网关 8081) POST /api/v1/aicore/ocr  {imageKey, docType, scene}
        └─ aicore POST /aicore/ocr → 202 {taskId}（此时精确 OCR 命中）
              TaskRunner → MockObjectStore.fetch(imageKey)
                → DeclaredRegionDetector（PNG 必须有 aicore_redactions 声明）
                → 脱敏 → MockOcrProvider.recognize（只按 imageKey+docType 哈希模拟）
                → ocr_result_YYYYMM + ai_task.model_meta（provider=mock, modelVersion=mock-ocr-v1）
  └─ 轮询 GET /api/v1/aicore/tasks/{taskId} → SUCCEEDED，result.fields 非空
        → 页面展示字段；adopt 沿用现有接口
```

要点：**上传字节进入的实例与任务取图读取的实例必须是同一个对象**，这是 A 能闭环的核心；其余均为围绕这一点的最小改造。

#### A-1 开关与配置（默认关闭）

- `services/aicore/src/aicore/core/config.py` 的 `Settings` 新增 `mock_object_store_base_url: str | None = None`（env `AICORE_MOCK_OBJECT_STORE_BASE_URL`；受既有 `env_prefix="AICORE_"`、`extra="forbid"` 约束）。
- **默认 `None`**：不启用时完全保持现状——`uploadUrl` 仍是 `https://oss.example.com/...`，启动日志与占位 WARNING 不变，现有测试无需修改；这也是防止「悄悄变成真实通道错觉」的开关。
- 显式设置时做**启动期 fail-closed**校验，任一不满足即拒绝启动：
  1. `env != "prod"`（`core/config.py:293`；test/dev 允许，test 的 main 装配本身不走，见 `main.py:144`）；
  2. `provider == "mock"`（`config.py:346` 的 Literal 之一；非 mock 不允许用本地替身）；
  3. 基址是 `http://` 且 host 仅回环（`127.0.0.1` / `localhost` / `::1`），不得带 path/query/fragment。建议验收固定 `http://127.0.0.1:8083`。
- 不新增第二个 CORS 配置项：允许来源固定为 H5 本机两个 origin（见 A-4）；不引入真实 OSS 凭据/密钥，签名密钥为进程内随机生成，不写入仓库、不打印。

#### A-2 签发行为（路由与字段不变）

- `POST /aicore/ocr/uploads` 的请求/响应字段、三条校验（`fileName` 必填→1001、含路径/超长→1003、`docType` 枚举→1003，`ocr_upload.py:80-97` 与 `api/ocr.py:353-397`）、`imageKey` 形状（`cert/oss/<YYYY>/<MM>/<docType 小写>/<账号 sha256 前 12 位>/<16 hex>.<ext>`，`:115-122`）**一律不变**。
- 启用时仅替换 `uploadUrl` 的基址与路径：`http://127.0.0.1:8083/aicore/mock-oss/{imageKey}?Expires={...}&Signature={...}`；TTL 沿用 600s（`:62`）；`Signature` 改为对 `imageKey`+`Expires` 的 **HMAC-SHA256（进程内随机密钥，constant-time 校验）**，替代现无密钥 sha256。未启用时保持原 `_upload_url` 实现不动。
- **不得静默**：启用时启动 INFO 写明「mock 对象存储替身已启用、仅本机、非真实 OSS」，并保留一条 WARNING（每进程至少一次）写明「mock 闭环，不是真实 OSS；真实 OSS 接入前 F4/G-1 仍开」。原占位模式的 `_warn_stand_in_once`（`ocr_upload.py:141-153`）在启用模式下换成等义的新告警，文案不得删「占位/非真实」措辞。

#### A-3 新非产品契约端点 + 同一实例的 store

- 新增 mock 专用路由（建议独立模块 `services/aicore/src/aicore/api/mock_oss.py`，文件名带 mock）：`POST /aicore/mock-oss/{imageKey:path}`。
  - 该路径只在本方案范围内存在、**不写入 `services/aicore/docs/openapi.yaml`、不进产品契约**；`/aicore/ocr/uploads` 与 `/aicore/ocr` 的对外契约不变。
  - 接收 `multipart/form-data` 的 `file` 字段（对齐 `uni.uploadFile name:'file'`，`ocr-data.ts:179-189`）；需要 FastAPI/Starlette 的表单解析依赖 **`python-multipart>=0.0.18`**（现状：`pyproject.toml` 未声明、`.venv` 未安装——缺失该依赖时无法解析 multipart）。
  - 校验顺序：`Expires` 未过期（≤600s 签发窗口）→ `Signature` 用 HMAC + `compare_digest` 匹配（不匹配/过期返回 403，不泄露是签名错还是 key 错）→ `imageKey` 符合上述形状、禁止 `..`、反斜杠、空段 → 文件大小上限（建议 10 MiB，超限 413）→ 仅接受一个 `file`（缺文件 400/422）。不要求 `X-User-Id`、不查 JWT（签名即授权，语义对齐 OSS 直传；**JWT/限流只在网关的 uploads 签发与 OCR 提交路径上，未放开**）。
  - 成功返回 200（空体或 `{"code":0}` 均可，端侧 `uploadFile` 不看响应体）；落字节到内存。**不打印字节、不打印签名/完整 URL**；日志只可记 `imageKey`（其账号段是 sha256 前 12 位，非账号明文）与结果码。
  - 新 store 建议 `services/aicore/src/aicore/service/mock_object_store.py`：内存 dict + 以 `Expires` 为界的惰性清理，同时实现 `ImageSource.fetch` 和 `put`；**不落盘、不写库、不写文件**；进程退出即丢。
  - 组合根 `main.py`：启用时创建一个 store 实例，同时 (1) 作为 `OcrTaskHandler(source=...)` 的 source（替换 `main.py:175`/`:188-197` 的替身注入），(2) 挂到 `app.state` 供 mock 上传路由取用。**禁止**让上传路由自己 new 一个 store、或让任务执行器仍用另一个 `InMemoryImageSource`——两个实例会导致 fetch 500/4003。
  - **单进程约束**：当前启动命令无 `--workers`（`start-demo.mjs:415`），store 只在单进程内有效；验收不得起多 worker；重启后已签发 URL 与已上传对象全部失效（须在证据和文档中写明）。
  - 不新增数据库表/迁移，不新增持久化；adopt 等既有读写路径不变。

#### A-4 CORS：只给 mock 上传路径做 scoped CORS

- 仅在 mock 上传路由/子应用上加 CORS，允许来源精确为 `http://127.0.0.1:5173` 与 `http://localhost:5173`（H5 本机开发/验收页面）；允许方法 `POST, OPTIONS`；允许请求头按实际预检最小放行（当前 `ocr-data.ts:179-189` 未传自定义头，若有则只放行 `Content-Type` 这类必需头）；`allow_credentials=false`；**不得使用 `*`**。
- **不得在 `create_app` 加全局 `CORSMiddleware`**，也**不得放行 `X-User-Id`**：aicore 直接以网关注入的 `X-User-Id` 取账号（`api/deps.py:12-18,54,124-127`），全局放开会让任意本机网页绕过网关直打 8083 伪造身份头；且 8083 虽然只绑回环，也不因此放宽。mock 上传路径本身不读 `X-User-Id`。
- MP（微信开发者工具/真机）不走浏览器 CORS；H5 若触发 OPTIONS（W138 H5 有 `OPTIONS` 记录 `requests-H5.json:290`），由 scoped CORS 应答。若复走时出现预检失败，只允许在该 mock 路径上增加**必需的**预检头/方法，禁止扩张到其他路径。
- 真机/他机访问 `127.0.0.1` 不可达：M1 验收仅限**本机** H5/微信开发者工具；不改变「仅本机」定位。

#### A-5 脱敏声明边界（M1 检测器，不是真实视觉检测）

- 复走验收须新造一张**带 `aicore_redactions` 的专用 PNG 测试图**（按 `services/aicore/tests/unit/test_desensitize.py:617` 的 `_pnginfo.add_text("aicore_redactions", "face:1,1,1,1")` 同款方式生成；放在**新证据目录**内，可作为页面选图的本机文件，**不得替换/不复写 W138 的 `w138-license-sample.png`**）。
- 证据与文档必须写明：「测试图带 `aicore_redactions` 声明，属 M1 `DeclaredRegionDetector` 的既定约定，**非真实视觉检测**；普通照片/无声明图仍 `4003 redaction-declaration-missing`」。
- **不推荐**让 mock store 或上传路由自动补声明/注入声明（会掩盖 M1 检测缺口，且等于改变检测器语义）；若用户坚持该路径，必须由用户拍板并如实标注、按设计变更流程走。
- 注意：第 3 处的 `MockOcrProvider` 仍不读字节，字段只由 `imageKey+docType` 哈希生成（§1.3 #5）；测试图声明只决定「取图/脱敏环节能否通过」，不使识别变成真实识别。

#### A-6 逐项 a)–g)

**a) 改动面（服务/文件/配置/启动方式）**

| 文件/对象 | 改动 | 说明 |
|-----------|------|------|
| `services/aicore/pyproject.toml`（+ 本地 `.venv` 安装） | 依赖加 `python-multipart>=0.0.18`；在已激活 `.venv` 中 `python -m pip install -e ".[dev]"`（`services/aicore/VENV.md:48-51`） | 仅 aicore 运行依赖；`.venv` 不入库；需 pip 源可达 |
| `services/aicore/src/aicore/core/config.py` | 新字段 `mock_object_store_base_url` + 启动校验 | 默认 None；prod/非 mock/非回环拒绝启动 |
| `services/aicore/src/aicore/service/mock_object_store.py` | **新增**：内存 store（put/fetch、过期）、HMAC 签名/校验、对象键形态校验、大小上限 | 不落盘/不写库/不打印密钥与字节 |
| `services/aicore/src/aicore/service/ocr_upload.py` | 启用时 `upload_url` 指向本地 mock 路径、签名改 HMAC；未启用分支不动；告警文案更新但不删「非真实/占位」 | 三条校验、TTL、key 形状不变 |
| `services/aicore/src/aicore/api/mock_oss.py` | **新增** mock-only 上传路由与 scoped CORS | 不写入 openapi；路径带 `mock-oss` |
| `services/aicore/src/aicore/main.py` | 启用时创建唯一 store、挂 `app.state`、注入 `OcrTaskHandler(source=store)`、补启动 INFO/WARNING；未启用路径原样 | 不删现 R27 WARNING（`main.py:182-186`） |
| `services/aicore/tests/...` | 新增 mock store/签名/路由/CORS/装配/完整链路用例；默认关闭模式保持既有断言 | 新代码单测覆盖率 ≥80%（项目约束） |
| `scripts/handover/start-demo.mjs` | **仅当 D6 同意**：在 `envBuilders.aicore`（:249-269，建议 :265 之后）注入 `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:8083` | 单一注入点，便于复现；否则只能在验收窗口临时注入 env |
| `services/aicore/docs/tech.md`、`services/aicore/docs/README.md` | **仅当 D5 同意**：M1 缺口登记改为「已增加本地 mock 对象存储替身（本机 mock 闭环）；真实 OSS 未接入、G-1 仍开；真实视觉检测未接入；mock 识别仍为哈希模拟」 | 设计文档增补，不新建 openspec change |
| `docs/联调口径/pending.md`（及 `README.md`/`changelog.md` 若需） | **仅按 D1/D5**：P-68 状态按用户结论回写；不改 P-42 历史、不改 W138 证据 | 产品经理不得代决 4.2 口径 |

**不改**：`apps/miniprogram` 源码与产物、`services/aicore/docs/openapi.yaml` 产品契约、gateway、acc/cred/prod/profile/assist/trade/delivery、数据库 schema（无迁移）、鉴权/限流/超时/熔断/NFR/PRD/AC/tasks、W138 证据。

**b) 证据形态（复走时应出现什么）**

前置（批准后实施者执行）：
1. 激活 `.venv` 后跑 aicore 全量测试与新增用例，记录命令、通过数、退出码；新增用例至少覆盖：默认关闭时 URL 仍为占位、启用时 URL 形态/Expires/Signature；过期/错签/篡改 key/超大/缺 file 全部拒绝；CORS 允许 5173 两 origin、拒绝其他 origin、无全局 CORS、不放行 `X-User-Id`；启用装配日志含 mock 替身与非真实 OSS 告警；uploads→mock 上传→精确 `/aicore/ocr`→SUCCEEDED→fields 的完整链路（带声明 PNG）；现有 `test_ocr_uploads.py:78-81` 断言与 `test_main_assembly.py:377,404-441` 启动日志断言在默认关闭模式保持通过。
2. 只重启 aicore，记新 PID/startedAt、`GET /health` 200、`127.0.0.1:8083` 监听；启动日志须含 `provider=mock`、mock 对象存储替身启用、非真实 OSS WARNING。

页面真实路径（H5 + MP 各一遍；**不以 curl 直连代替页面复走**）：
1. 页面上传按钮发起：`POST /api/v1/aicore/ocr/uploads` → 200；响应 `uploadUrl` 指向 `http://127.0.0.1:8083/aicore/mock-oss/cert/oss/...?Expires=...&Signature=...`（与 W138 的 `oss.example.com` 明确区分）。
2. 端侧直传该 URL：multipart `file` → **200**；记录实际请求/响应（URL、字段名、状态码；不打印签名也可保留脱敏后的 URL）。uploadFile 回调成功本身不算通过（§1.3 #7）。
3. 精确 `POST /api/v1/aicore/ocr`（后端 `/aicore/ocr`）→ **202 + taskId**，该行命中数从 0 变 ≥1；不能再只停在 uploads 200。
4. 轮询 `GET /api/v1/aicore/tasks/{taskId}` 至 **SUCCEEDED**；`result.fields` 非空、值为脱敏值、confidence ≥0.70；页面渲染出字段（记录接口 JSON 与页面截图/网络记录）。adopt 可选，如走则 `adopted=true`、不重复落库语义沿用 P-42/P-48。
5. mock 血缘：只读查库 `ai_task` 对应行 `model_meta.provider=mock`、`modelVersion=mock-ocr-v1`（五键结构见 `provider/results.py:118-132`；`TaskResult` 公开面不含 modelMeta）；或启动日志/任务日志；查询不得打印密钥；不写库、不打印账号明文。
6. 证据目录每条标题标注「**mock 通道 + 本地替身对象存储 + 带声明测试图（仅 M1 机制）**」；结论只写「mock 链路走通」，**不得**写「OCR 通过」「真实 OSS/云通道已验证」「识别准确」；不复写/不覆盖 W138 目录。

**c) 是否触及 `apps/miniprogram` 产物重建**

- **不需要**。`uploadUrl` 是服务端下发的数据，现有 `apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:219-240` 的 `requestOcrUploadTicket` → `uploadCertificateFile` 直接把它交给 `uni.uploadFile`；失败不提交逻辑（`use-ocr.ts:110,276-282,348,530-537`）不变。H5 与小程序源码、H5 单文件产物均无需重建（页面验收用现有 dev 服务或既有产物）。
- 附注（既存环境问题，不由本方案解决）：W131 11:47 记录 `06-启动包/h5/index.html` 缺失未构建；若复走时 H5 无可用产物，应另行按环境流程处理，不能把「产物缺失」混进 OCR 方案。
- 如果用户要求页面显示「mock」标识、替换验收测试图或改提交行为，才另行决定并另列改动。

**d) 是否需重启服务（哪些）**

- **仅重启 aicore**（当前 state pid 4072 / 监听 1380 的父/子进程链，通过现有 handover 启动方式整体重启；新 PID/startedAt 记入证据）。依赖安装须在重启前完成。
- 一律不动：gateway 11220/8081、acc 13332/8080、cred 6700/8085、prod 14120/8086、profile 8520/8088、assist 8760/8082、trade 11608/8087、delivery 11852/8084（PID 为 17:2x state.json 现值，复走时按实际记录）；不动数据库、Redis、Docker 容器；不 commit。
- 若批准 D6 并修改 `start-demo.mjs`，需走其 aicore 重启入口，但仍只重启 aicore；gateway 等其他服务不重启。

**e) 是否触及契约/设计变更、是否走设计冻结**

- **公共契约不变**：`services/aicore/docs/openapi.yaml` 的 `/aicore/ocr/uploads` 请求/响应字段、`/aicore/ocr`、`TaskResult`、`OcrUploadTicket` 均不改；`uploadUrl` 仍是「短时有效的一次性签名 URL」形状（mock 场景下指向本机），示例仍是占位示例，不改契约文本。
- **设计需增补（单列，走设计定稿/冻结后实施）**：新增 mock-only 上传端点（明确不进 openapi）、`AICORE_MOCK_OBJECT_STORE_BASE_URL` 开关及 fail-closed 条件、同一 store 实例注入、单进程/重启即丢约束、scoped CORS 边界（不放 `X-User-Id`）、签名与大小上限、默认关闭语义；同时更新 `tech.md`/`README.md` 的 M1 缺口登记（真实 OSS 未接入、G-1 仍开、真实视觉检测未接入、mock 识别为哈希模拟）。建议**不新建 openspec change**，作为架构师定稿的 M1 设计变更记录并经用户确认后实施；若用户/流程要求把 mock 端点写进 `openapi.yaml` 或改 `OcrUploadTicket` 语义，则升级为契约变更，必须另行走设计冻结（本方案不建议）。
- 不碰 `openspec/changes/add-handover.../tasks.md:43`（保持 `[ ]`）、不改 W138 证据、不改 `fix-miniprogram-page-defects` 已归档的设计/任务记录。

**f) 对 4.2 验收判据/PRD 的影响**

- 本方案**不修改** 4.2 判据、PRD、AC 任何文字；`docs/qa/...` W138 记录不变。
- 若用户按 D1 接受 mock 闭环，**只能**把 08 结论写为「mock 链路闭环可走通（mock 通道 + 本地替身存储 + 带声明测试图，M1 口径）」，同时保留：「真实 OSS 未接入（F4/G-1 仍开）；真实视觉检测未接入；mock 识别为哈希模拟值；4.2 是否列为受限项由用户决定」。若用户不接受，4.2 08 维持「阻断/未通过」。
- 无论哪种，均不得写「OCR 通过」「真实云通道已验证」。

**g) 工作量/风险/回滚**

- 工作量：**约 1–1.5 人日**（含新增测试、CORS/安全用例、完整链路证据复跑、文档登记）；pip 安装与 aicore 重启另计小时级。
- 风险：
  1. `.venv` 无 `python-multipart`，需 pip 源可达；装不上则 A 在不改前端的前提下不可行，需停下来上报（备选见 §2.3）——这是唯一可能使 A 不可行的前置风险。
  2. 新增本机上传端点与 CORS 是攻击面：必须以回环绑定 + HMAC 签名 + 过期 + 大小上限 + 形状校验 + scoped CORS（不放 `X-User-Id`）收窄；不得为图省事放开全局 CORS 或加入网关匿名白名单。
  3. 内存 store 单进程、非持久：重启失效；无法扩展多 worker；验收只在本机单进程成立。
  4. 仍非真实 OSS、非真实视觉检测、非真实识别；回归正常照片仍 4003；不得把 mock 结果当真实能力。
  5. 端侧 `uploadFile` 不检查状态码：若 mock 上传 403/413 被端侧当成功继续提交，会落到任务失败（4003/其他）；验收以 202 + SUCCEEDED + fields 为准，失败截图也须如实记录。
  6. H5 产物缺失（`06-启动包/h5/index.html`）是既存环境问题，可能影响页面复走；不由本方案修复，需另行处理/记录。
- 回滚（一个提交范围/一次重启内）：撤销 aicore 代码（新文件删除、`ocr_upload.py`/`main.py`/`config.py` 恢复原状）、撤销 `pyproject.toml` 依赖（可选保留安装）、移除已注入的启动器 env、恢复 `tech.md`/`README.md` 与（若已回写）P-68 状态；只重启 aicore。无 DB 迁移，无磁盘数据，内存对象随重启消失。

### 2.2 选项 B（备选，不推荐）：本地 MinIO/S3 兼容对象存储

- 思路：Docker 启动 MinIO（或同类的本机 S3 兼容服务），aicore 新增对象存储 SDK 依赖（如 boto3/minio）与 S3 取图 source，签发真实 **presigned URL**；配置桶、access key/secret（不入库）、CORS（MinIO 侧对 5173）、localhost 网络；端侧仍走 `uni.uploadFile` 直传，任务从 MinIO 取图后脱敏交给 mock provider。
- 逐项：
  - a) 改动面：新容器/端口/卷、MinIO 配置与凭据管理、aicore 新依赖与 source 替换、`main.py` 装配、CORS、启动脚本、文档；不能改动真实云凭据；
  - b) 证据形态：同 A 的页面真实路径（uploads 200 → presigned URL 上传 200 → 精确 `/aicore/ocr` 202 → SUCCEEDED/fields），并证明取图来自 MinIO；但**仍是本地替身，证据必须标 mock**；
  - c) 前端：无需重建（同 A）；
  - d) 重启/启动：需启 MinIO 容器 + 重启 aicore（及可能的网络/端口变更）；不得动其他服务；
  - e) 契约/设计：契约可不变（presigned URL 形状更接近真实 OSS）；设计仍需登记 M1 替身与 MinIO 依赖、凭据管理；走设计定稿；
  - f) 4.2 判据：与 A 同样的 mock 口径限制；真实 OSS 台账仍开；
  - g) 工作量/风险/回滚：约 **3–5 人日**，风险高——Docker Desktop 在 2026-12-20 早先不可达（W131 09:29 note 记录）；需镜像拉取网络、容器/端口/卷管理、凭据管理与清理，证据和运维成本远高于 A；回滚需停容器删卷并撤销依赖/代码/配置。仅作备选列出，不推荐。

### 2.3 已评估但未选/不可行（及理由）

| 方案 | 为什么不行/不选 |
|------|-----------------|
| 改 hosts 把 `oss.example.com` 指到本机 + 本地 HTTPS/80 服务 | 需管理员改 hosts、证书信任、全局环境污染，脆弱且不可复现；不能解决取图源与脱敏声明边界，且仍要自建上传端点。 |
| 经网关暴露 mock 上传端点并加白名单 | 上传沿用直传语义、无 token；改网关鉴权白名单会放宽安全策略（P-68 禁止）；违背「上传不经网关」的 OSS 直传形态。 |
| 前端跳过直传或上传失败后继续提交 | 违反真实调用链；现有端侧逻辑（`use-ocr.ts:110,276-282`、`ocr-data.ts` 单测）钉死「未取到对象键不提交」；会被误当闭环。 |
| 用夹具结果/预置成功任务替代识别结果 | P-68 明令禁止（MUST NOT 用夹具当识别结果）；也掩盖真实链路是否打通的判断。 |
| 替身自动补脱敏声明/注入声明 | 掩盖 M1 `DeclaredRegionDetector` 的真实检测缺口，等于改变检测器语义；只能由用户拍板并如实标注、走设计流程（不推荐）。 |
| 前端改为经网关 JSON/base64 上传 | 改动大（两端源码与 H5 产物）、偏离 OSS 直传语义、需前端重建；并可能触及契约；超出本方案最小改动。 |
| 把 `POST /aicore/ocr` 改为直接收 multipart 图片 | 公共契约变更（请求体形态改变），须走设计冻结且前端需改造；不是 P-68 的最小解。 |
| 真实 OSS/云 OCR 接入 | 需采购与凭据，当前不允许/未具备；本方案目标是 mock 闭环，不碰真实云凭据。 |

---

## 3. 写法禁区（复走与报告必须遵守）

1. **不得**写「OCR 通过」「真实云通道已验证」「真实 OSS 已验证」「识别准确」；正确写法是「mock 通道 + 本地替身对象存储 + 带声明测试图（仅 M1 机制）的链路走通」。
2. **不得**用「uploads 200」或「`uni.uploadFile` success 回调」替代 `/aicore/ocr` 202 + 任务 `SUCCEEDED` + `result.fields`（前端回调不查 statusCode、H5 任意 HTTP 状态都 resolve，见 §1.3 #7）。
3. **不得**用夹具结果、外链占位图、预先存在的任务当本轮识别结果；必须是两端页面真实路径产生的新请求。
4. **不得**为过点关闭鉴权/限流、把上传路径加入网关白名单、放宽 CORS 到 `*`/放行 `X-User-Id` 或改用真实云凭据。
5. **不得**覆盖/改写 W138 证据、`openspec` 任务勾选、P-42 历史与已归档设计；本方案不触碰 `tasks.md:43`。
6. **不得**把 mock 闭环写成 F4/G-1 收口；真实 OSS 接入前台账仍开，`tech.md:702` 的三处替身替换仍是后续设计。
7. 任何需要用户拍板的 4.2 验收范围/口径调整，只能由用户明确同意；产品经理不得代决，架构师也不自行决定。

---

## 4. 推荐方案与理由

**推荐选项 A。**

- 它直接补齐 P-68 要求的「mock 上传票据指向本机可达地址 / 在服务内直接落图」两种形态中的同一件事：本机可达的 mock 存储 + 同一进程内可写图像源；打通「uploads → 直传 → `/aicore/ocr` → 识别结果」真实调用链，且前端零改动、公共契约零改动、只重启 aicore。
- 默认关闭 + fail-closed 校验（非 prod、仅 mock、仅回环），最小化对现有环境与测试的影响；明确告警与文档登记避免「mock 被当真实」。
- 相比 B 不需要额外容器/端口/SDK/凭据管理，工作量与回滚风险都低一个数量级；适合当前「先出方案、待批准再落地」的节奏。
- 它**不解决**也不声称解决真实 OSS、真实视觉检测、真实识别；这些继续作为 F4/G-1 与后续真实接入项保留。

---

## 5. 本轮范围与未落地声明

- 本报告只写文件 `.tmp/w142-08-ocr-plan-20261220/PLAN.md`（新目录/新文件）；**未修改**任何源码、配置、依赖、数据库 schema、启动脚本、任务、契约、口径文件；**未重启/启停**任何服务、容器、数据库、Redis；**未 commit**；**未写库**；未打印任何密钥。
- `docs/qa/.../08-merchant-ocr/` 的 W138 证据未复制、未改写、未覆盖；`openspec/.../tasks.md:43` 保持 `[ ]`。
- W145 只读复核回执已收到并已并入 §8；W145 未修改任何文件/配置、未启停服务、未连接数据库、未 commit。其结论与本文无实质冲突。
- 本方案中的「批准后」动作（装依赖、改代码、重启、页面复走、证据与文档回写）均**未执行**。

---

## 6. 待用户决策（请逐项给出同意/不同意，或指定其他方案）

- **D1（4.2 口径）**：是否接受「mock 闭环」作为 4.2 08 的验收口径——即 08 可记为「mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）」，同时明确真实 OSS、真实视觉检测、真实识别均未接入、F4/G-1 仍开？若不同意，08 维持「阻断/未通过」；是否把 OCR 列为 4.2 受限项也请一并拍板（产品经理不得代决）。
- **D2（实施批准）**：是否批准按选项 A 实施——aicore 新增 `POST /aicore/mock-oss/{imageKey:path}` mock 专用端点、可写内存图像源、`AICORE_MOCK_OBJECT_STORE_BASE_URL` 配置（默认关闭）、scoped CORS（仅 5173 两 origin）、进程内随机 HMAC 签名、新增依赖 `python-multipart>=0.0.18` 并安装到 `.venv`？
- **D3（M1 边界）**：是否接受「仅带 `aicore_redactions` 声明的专用测试 PNG 可走通，任意普通照片仍 4003 `redaction-declaration-missing`」？是否需要另行拍板「替身补声明/声明注入」等策略（不推荐，若坚持须按设计变更并如实标注）？
- **D4（重启）**：是否允许实施/复走时**只重启 aicore**（记录新 PID/时间；不动 gateway/acc/cred/prod/profile/assist/trade/delivery、DB、Redis、容器）？
- **D5（文档回写）**：是否批准更新 `services/aicore/docs/tech.md`、`README.md` 的 M1 缺口/替身登记，并按 D1 结论回写 `docs/联调口径/pending.md`（及索引/changelog 如需）的 P-68 状态？`openspec` 与 W138 证据不改不勾。
- **D6（启动器注入）**：是否批准在 `scripts/handover/start-demo.mjs` 的 aicore 环境组装中注入 `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:8083`（建议单一注入点，便于复现）；还是只在验收窗口临时注入 env？
- **D7（设计冻结形式）**：本方案只登记为 M1 设计文档增补（架构师定稿、不新建 openspec change、不把 mock 端点写进 `openapi.yaml`）是否足够？还是要求另开设计冻结流程？（若要求把 mock 端点写入 openapi 或改 `OcrUploadTicket` 语义，则升级为契约变更另走设计冻结，本方案不建议。）

---

## 7. 证据与引用索引

### 7.1 运行事实（本轮只读）

- `state.json`（aicore 节）：`{pid:4072, port:8083, startedAt:"2026-12-20T01:59:18.065Z", log:".tmp\\handover-launch\\logs\\aicore.log"}`。
- `netstat -ano | grep -E ':(8083)\s'` → `TCP 127.0.0.1:8083 0.0.0.0:0 LISTENING 1380`。
- `test -f services/aicore/.env` → missing；`ls services/aicore/uv.lock` → 不存在；`pyproject.toml` 无 python-multipart。
- `.tmp/handover-launch/logs/aicore.log:1055`（provider=mock / 通道已装配 / 图像源注册表为空）、`:1080`（占位 uploadUrl + 非真实 OSS 告警）。
- `scripts/handover/start-demo.mjs:207,224,244`（各服务 AICORE base）、`:249-269`（env，`:251` `AICORE_ENV=dev`、`:265` `AICORE_PROVIDER=mock`）、`:415`（uvicorn 127.0.0.1:8083 启动）。

### 7.2 源码/契约/设计（只读，行号以当前工作树为准）

- `services/aicore/src/aicore/service/ocr_upload.py:3-18,59,62,72-77,80-112,115-122,134-138,141-153`
- `services/aicore/src/aicore/api/ocr.py:180,353-397,420-452`（uploads 路由；只签发不落库）
- `services/aicore/src/aicore/service/ocr_service.py:167-187,234-289,465-539,542-587`
- `services/aicore/src/aicore/service/desensitize.py:12,23-33,69,167,223-226,237,246,249-271`
- `services/aicore/src/aicore/provider/mock.py:66,91-92,106-108,122-130,202,233,256,497,500-530`
- `services/aicore/src/aicore/provider/results.py:100-132`（`as_model_meta` 五键）
- `services/aicore/src/aicore/main.py:140-259,307-348`（装配、WARNING、create_app、无 CORSMiddleware）
- `services/aicore/src/aicore/api/deps.py:12-18,54,124-127`（`X-User-Id` 信任边界）
- `services/aicore/src/aicore/core/config.py:262-268,293,346`（env_prefix/extra/env/provider）
- `services/aicore/pyproject.toml:11,18`；`services/aicore/VENV.md:6-27,48-53`
- `services/aicore/docs/openapi.yaml:977-1033,989-1014,1140-1154,1183-1245`；`docs/tech.md:58,134,383,513,635-636,644,682-683,702`；`docs/README.md:91-92`
- `services/gateway/src/main/resources/application.yml:67,70,132,138,267-269,298,324`（CORS 仅网关；aicore 路由 `/api/v1/aicore/**`）
- `apps/miniprogram/src/pages/merchant/ocr/ocr-data.ts:54-55,170-254`；`use-ocr.ts:110,276-282,348,530-537`
- `apps/miniprogram/node_modules/@dcloudio/uni-h5/dist/uni-h5.es.js:20560,20586-20592`（上传回调不判状态码）
- `openspec/changes/fix-miniprogram-page-defects/design.md:77`、`tasks.md:33`；`openspec/changes/add-handover-package-and-perf-dashboard/tasks.md:43`
- `docs/联调口径/pending.md:74,107`；`README.md:164,206`；`changelog.md:10,21`；`docs/qa/prd34-4.2-eight-mainlines-20261220/08-merchant-ocr/`（W138 现场，仅引用）

### 7.3 测试基线（只读）

- `services/aicore/tests/api/test_ocr_uploads.py:1-9,78-93,96-139`（只验签发层；默认关闭模式下这些断言保持；不降低 URL/key/Expires/Signature 判据）
- `services/aicore/tests/integration/test_main_assembly.py:377,404-416,423-458,461-498`（启动日志断言；默认关闭不变，启用模式新增用例）
- `services/aicore/tests/api/test_ocr_pipeline.py` 与 `test_ocr_pipeline_mysql.py`（测试侧持有同一 source 实例登记图像；A 的完整链路测试对齐此模式）
- `services/aicore/tests/unit/test_desensitize.py:101,617`（`aicore_redactions` 声明 PNG 样例来源）
- `services/aicore/tests/unit/test_cpu_pool.py:75`（测试 PNG 生成方式）

---

## 8. W145 独立复核结论（已合并）

> 来源：软件公司-后端工程师 #W145 只读核查回执（2026-12-20，已返回）。W145 声明：未修改任何文件/配置、未启停服务、未连接数据库、未执行 commit。以下仅摘录与本文相关的确认、补充与未确认项。

### 8.1 独立确认（与本文无实质冲突）

- **上传只签发、不落库**：`POST /aicore/ocr/uploads` 路由 `api/ocr.py:367-397`（前缀 `:180`），请求/响应模型 `:353-364`，只签发不校验内容不写库；`grep StaticFiles|FileResponse|mount(|/static|/files|/download|aiofiles` 在 aicore 源码无命中，`core/config.py` 搜索 `oss|upload|bucket|s3` 无命中，当前没有任何本地存储或对象存储替身。与本文 §1.3 #1/#2 一致。
- **取图源为空**：`InMemoryImageSource` `desensitize.py:229-246`、`DeclaredRegionDetector` `:69,167-207,219-226`；生产代码无 `register`，仅测试登记（`tests/api/test_ocr_pipeline.py:200-211`、`tests/integration/test_ocr_pipeline_mysql.py:265-268`）；空源提交必然在 `source.fetch`（`ocr_service.py:269`）返回 `4003 image-source-missing`。与本文 §1.3 #3/#4 一致。
- **提交/执行/查询全链路**：`POST /aicore/ocr` `api/ocr.py:247-253`（请求体 `:148-164`、校验 `:286-288`、写 `input_json` 与阈值 `:277-279,292-306`、202 + `TaskAccepted` `:307`）；`OcrTaskHandler._load_payload` `ocr_service.py:342-406`；`source.fetch` `:269`、脱敏 `:270`；`select_providers` `provider/selector.py:141-166,187-197`；`MockOcrProvider.recognize` `provider/mock.py:500-530` 只按 `imageKey+docType` 摘要生成字段、**不看图片像素**；`_store` 写 `ocr_result_YYYYMM` 与 `ai_task.model_meta` `ocr_service.py:465-539`（`:511,531-533`）；`TaskResult`/`OcrResult`（`api/tasks.py:161-225`、`openapi.yaml:1140-1154,1183-1240`）响应不含 model_meta/provider。与本文 §1.3 #5/#7、§2.1 A-0/A-6 b) 一致。
- **运行事实**：W145 于 2026-12-20 17:21 本地复核 8083 仍为 `127.0.0.1:8083 LISTENING 1380`，PID 4072（venv 启动器，9:59:17 启动，父 3040）与 PID 1380（子进程，9:59:18 启动）为准；日志 `.tmp/handover-launch/logs/aicore.log:1047-1057` 确认启动参数、空源 WARNING 与 `provider=mock`；全日志只命中 4 条 `POST /aicore/ocr/uploads 200`（`:1081-1083,1085`）与 `:1080` 占位告警，**没有精确 `POST /aicore/ocr` 记录**。与本文 §1.2、§1.1 一致。
- **mock 血缘只在库内**：`_identity()`（`provider/mock.py:408-415,497-498`）给出 `provider=mock`、`model_version=mock-ocr-v1`；`as_model_meta`（`provider/results.py:118-132`）五键；`query.py:22-28` 说明 `model_meta` 为内部列，`load_model_meta`（`:229-299`）无路由暴露。因此需只读查 `ai_task.model_meta`（本文 §2.1 A-6 b) #5），公开响应无法直接展示 mock 标注。
- **既有测试冲突与规避**：`tests/api/test_ocr_uploads.py:78-81` 要求 `https://` 且 URL 含 key/`Expires=`/`Signature=`；本文 A 以「默认关闭」保持既有断言不改，启用模式新增用例断言本地 `http://127.0.0.1:8083/aicore/mock-oss/...` 并保留 URL/key/Expires/Signature 判据。与 W145 指出的冲突一致，**未降低既有判据**。
- **关键 gap 与 A 的对应**：W145 指出仅预置样例图会因 `uploads` 随机 key（`ocr_upload.py:115-122`，含账号哈希分桶）仍 `fetch` 4003；本文 A 让上传字节进入**同一**内存 store 供 `OcrTaskHandler(source=store)` 读取，正是对这一点的处理，不是仅预置样例图。
- **工作量与重启**：W145 估算 A（本地存储替身）约 0.5–1 人日、B（本地图像源）约 0.5–1 人日，实际须按 A+B 一体评估约 1–1.5 人日，与本文 §0/§2.1 g) 一致；W145 确认代码/配置生效**只需重启 aicore**、TTL 600s 无需数据清理、无库表迁移（与本文 A-6 d)/g) 一致）。若让上传走 gateway 才需另改/重启 gateway，本方案不走该路。
- 证据路径差异（非冲突）：W145 引用的是 `.tmp/w138/attempt1/08-merchant-ocr/h5-ocr.json:45,59,71` 与 `.tmp/w138/attempt2/evidence/08-merchant-ocr/mp-ocr.json:39-47,64,111` 原始抓包；本文 §1.1 引用的是正式归档 `docs/qa/prd34-4.2-eight-mainlines-20261220/08-merchant-ocr/requests-H5.json:251,274,290` 与 `mp-ocr.json:34,46,64,111`。两者记录同一失败事实（uploads 200 → OSS DNS 失败 → 无 OCR 请求），行号不同源于文件不同，均为 W138 证据，均未被本轮改写。

### 8.2 W145 未确认项（对实施/验收的约束）

- W145 **未直接 curl** `/aicore/ocr/uploads`（只读约束），响应样例取自 W138 抓包；`aicore.log` 不含响应正文。
- 日志中**无精确 `POST /aicore/ocr` 运行样本**，完整链路判断来自源码与既有测试；W145 未执行写库或提交请求。
- W145 未核查 H5/小程序 OCR 页面如何消费 `uploadUrl`、是否接受本地 `http://` 地址、新增 mock 标注如何展示。**架构师已直接读前端源码**：`ocr-data.ts:170-254` 直接使用服务端下发的 `uploadUrl`，`use-ocr.ts:110,276-282,348,530-537` 要求先取到对象键/上传成功才提交；因此上传地址改本地 http 不要求重建前端，但**实际** H5/MP 是否接受本地地址与页面展示仍须在 D2 批准后的页面复走中验证（不能仅凭源码断言）。
- 本地 `127.0.0.1:8083` 从微信开发者工具/真机是否可达、小程序上传域名白名单是否放行：**未确认**。本方案与验收范围限定**本机** H5/微信开发者工具，不承诺真机/他机；复走若受限，按实际记录并另行上报。
- 生产真实 OSS/桶/CORS/鉴权接入方案未定；本方案只给 mock 替身，F4/G-1 仍开。
- `ai_task.model_meta` 实际业务行 W145 未查库（遵循只读/不碰库约束）；血缘写入依据源码与单测，页面复走时再按只读 SQL 核对（不打印密钥/账号明文）。

### 8.3 对方案的影响结论

- **不改变推荐选项 A、D1–D7 与工作量估算**；W145 的独立核对加强了两处事实基础（「无任何本地存储/替身」「必须同一 store 解决随机 key 对齐」），并明确验证边界（仅本机、需页面复走确认 H5/MP 对本地 http 的接受度）。
- W145 提到的「若要在轮询响应返回 mock/provider/imageSource 须改契约与设计，建议先 ask_back 走设计冻结」属于**可选的 C 项**，本方案不采纳、不改契约；mock 标注依赖库内 `model_meta`、启动/签发告警与证据标题（详见 §3）。
- 实施前无待订正项；D1–D7 仍按 §6 待用户拍板。
