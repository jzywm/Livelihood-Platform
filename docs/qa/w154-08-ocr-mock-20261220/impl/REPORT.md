# W154 · 08 商户 OCR mock 闭环实施报告（仅 aicore）

- 工单：W154（软件公司-后端工程师），按 `.tmp/w142-08-ocr-plan-20261220/PLAN.md`（340 行）实施。
- 方案副本：`docs/qa/w154-08-ocr-mock-20261220/PLAN.md`，48728 字节，sha256 `babf20a565f90cf07f7956505f3b4fecf6cdebf4212b7b9f418d2438f6d58a13`（原样复制，未改写）。
- 执行时间：2026-12-20 20:42 起，本报告定稿时间 2026-12-20 23:09（Asia/Shanghai）。
- 本单只做实施与 aicore 单服务重启；不做页面级复走，不判定 4.2 / 08 的验收结论，不勾选任何复选框，未 commit。

## 1. 实现内容

按 PLAN.md §2.1 选项 A（仅 aicore）与 §3 写法禁区落地：

1. `services/aicore/pyproject.toml`：增加 `python-multipart>=0.0.18`；已安装到 `services/aicore/.venv`（见 §2）。
2. `src/aicore/core/config.py`：新增 `Settings.mock_object_store_base_url: str | None = None`（字段 L362，env `AICORE_MOCK_OBJECT_STORE_BASE_URL`）；校验在 L647 起，基址形状校验 `_mock_store_base_url_violation` 在 L736 起。默认 None 保持现状；显式设置时 fail-closed：`env != prod`、`provider == mock`、`http://` 且 host 仅回环（`127.0.0.1` / `localhost` / `::1`）、不带 path/query/fragment，任一不满足拒绝启动。
3. 新增 `src/aicore/service/mock_object_store.py`：进程内内存 dict，`put`/`fetch`、按 `Expires` 惰性清理（`purge_expired`）；进程内随机 HMAC-SHA256 密钥（`secrets.token_bytes(32)`，L111；不落盘、不写死、不打印）；`hmac.compare_digest`（L138）；对象键形态校验（L71 `is_valid_image_key`）；10 MiB 上限（L52 `MAX_IMAGE_BYTES = 10 * 1024 * 1024`）；`issue_url`（L145）签发 `uploadUrl`；不落盘、不写库、不写文件；实现 `ImageSource.fetch`（L168）。
4. `src/aicore/service/ocr_upload.py`：启用分支（L131 起）把 `uploadUrl` 改为 `http://<回环基址>/aicore/mock-oss/{imageKey}?Expires=...&Signature=...`（基址取配置），签名改 HMAC-SHA256，TTL 仍 600s，uploads 三条校验与 imageKey 形状不变；未启用分支（`mock_store is None`）保持原 `https://oss.example.com` 实现与占位告警不动。启用时启动/首次签发有「本机 mock 对象存储替身」「mock 闭环，不是真实 OSS」「F4 / G-1 仍开」告警（L183 起，与 `main.py` 启动日志配套），未删除「非真实/占位」措辞。
5. 新增 `src/aicore/api/mock_oss.py`：`POST /aicore/mock-oss/{imageKey:path}`（L106，`include_in_schema=False`），multipart `file` 字段；校验顺序为 `Expires` 窗口（L122）→ HMAC（不匹配/过期统一 403，不泄露差异，L125-130）→ key 形状 → 大小（L137 起，超限 413）→ 仅一个 `file` 字段（缺 400/422）；成功 200。scoped CORS 中间件只放 `http://127.0.0.1:5173` 与 `http://localhost:5173` 两个 origin，方法 POST/OPTIONS，`allow_credentials=false`，无 `*`、不放行 `X-User-Id`（L179 起）；`create_app` 未加全局 CORS；该端点不要求 JWT / `X-User-Id`（签名即授权）；日志不打字节、签名、完整 URL、密钥。
6. `src/aicore/main.py`：启用时（L182-189）创建唯一 `MockObjectStore` 实例，写入 `app.state.mock_object_store`（L188），并令 `source = mock_store`（L189）注入 `OcrTaskHandler`；mock 上传路由从 `app.state` 取同一实例，不存在时 fail-closed 404；默认路径 R27 告警保留（L200 仅改变告警里的图像源说明）；路由与 scoped CORS 在 L386/L390 装配；未引入多 worker。
7. 文档：`services/aicore/docs/README.md`（M1 口径注记 L92-93 附近）与 `docs/tech.md`（§9.6 L514、L58、L81、L134、L607 等）登记「本地 mock 对象存储替身」：本机 mock 闭环、默认关闭、启用条件、边界（真实 OSS 未接入、F4 / G-1 仍开）。
8. 测试：新增 5 个测试文件、共 44 个用例；改动 `tests/integration/test_main_assembly.py`（跟随 main.py 缩进更新变异断言，不降低判据）与 `tests/unit/test_config.py`（`EXPECTED_FIELDS` 增加新字段名）。默认关闭模式下既有断言（`tests/api/test_ocr_uploads.py:78-81`、`tests/integration/test_main_assembly.py` 启动日志断言）保持通过，未放宽。

## 2. 依赖安装

命令（`services/aicore` 下，使用该 venv 的 python -m pip）：

```
./.venv/Scripts/python.exe -m pip install "python-multipart>=0.0.18"
```

输出（`impl/pip-install.log`，466 字节；退出码 0，由安装输出与后续测试通过佐证）：

```
Collecting python-multipart>=0.0.18
  Downloading python_multipart-0.0.37-py3-none-any.whl.metadata (6.5 kB)
Downloading python_multipart-0.0.37-py3-none-any.whl (33 kB)
Installing collected packages: python-multipart
Successfully installed python-multipart-0.0.37

[notice] A new release of pip is available: 25.0.1 -> 26.3.1
```

未换源、未改用其他依赖；`pyproject.toml` 已同步声明，容器/部署镜像未在本单重建。

## 3. 改动文件（`git diff --numstat`，10 个已跟踪文件）

| 文件 | + | - |
|---|---:|---:|
| `services/aicore/.env.example` | 7 | 0 |
| `services/aicore/docs/README.md` | 3 | 1 |
| `services/aicore/docs/tech.md` | 12 | 10 |
| `services/aicore/pyproject.toml` | 5 | 0 |
| `services/aicore/src/aicore/api/ocr.py` | 7 | 1 |
| `services/aicore/src/aicore/core/config.py` | 78 | 0 |
| `services/aicore/src/aicore/main.py` | 61 | 19 |
| `services/aicore/src/aicore/service/ocr_upload.py` | 42 | 1 |
| `services/aicore/tests/integration/test_main_assembly.py` | 2 | 2 |
| `services/aicore/tests/unit/test_config.py` | 2 | 0 |

合计：+219 / -34（10 文件）。

### 新增文件（源码/测试/方案）

| 文件 | 字节 | sha256 | 用例数 |
|---|---:|---|---:|
| `services/aicore/src/aicore/service/mock_object_store.py` | 9375 | `5a6ca5cd8643afa0ac798351ade343b8fc23f11f8da20585585a726f3e14bfd2` | — |
| `services/aicore/src/aicore/api/mock_oss.py` | 11034 | `ea1e6a00c039d43d887eaa4adea90f2450369c68995d413347109e0c4eddbaa6` | — |
| `services/aicore/tests/unit/test_mock_object_store.py` | 11450 | `1706fa04e994974178c51cc63b8279c9876330181d915938cc043f5b6c342255` | 17 |
| `services/aicore/tests/unit/test_config_mock_store.py` | 8155 | `00ba407b49b871e485b126491d24678d802fab2366d377d051e6ce646ef2c248` | 8 |
| `services/aicore/tests/api/test_mock_oss.py` | 12723 | `e30788dd69bd4f4a6fe929fb0440340eb35721321ef2bbb20e64e7b1fb146226` | 15 |
| `services/aicore/tests/api/test_ocr_mock_chain.py` | 5823 | `d2a7d8ed96b25dc9deae7d3a91c78db533898c04bccdc7bba0fe7bbe6f7e1b37` | 1 |
| `services/aicore/tests/integration/test_main_mock_store.py` | 5541 | `54db299226b491de68aede6d2e5db1b5f6b031d23fbb59bd5d82dad7df5315eb` | 3 |
| `docs/qa/w154-08-ocr-mock-20261220/PLAN.md` | 48728 | `babf20a565f90cf07f7956505f3b4fecf6cdebf4212b7b9f418d2438f6d58a13` | — |

`git status --porcelain services/aicore` 本单相关仅上述 10 个 `M` + 7 个 `??`；另有他人未跟踪文件 `services/aicore/deploy/Dockerfile`，本单未触碰、未纳入。

## 4. 静态校验

在仓库根运行：

- `node scripts/check-doc-consistency.mjs` → 退出码 0；输出：`PASS 19 / FAIL 0 / SKIP 3`、`无差异。`（`impl/doc-consistency.log`、`impl/doc-consistency-exit.txt`）。
- `npx openspec validate --all --strict` → 退出码 0；输出：`Totals: 33 passed, 0 failed (33 items)`（`impl/openspec-validate.log`、`impl/openspec-validate-exit.txt`）。
- `./.venv/Scripts/python.exe -m ruff check src tests`（`services/aicore` 下）→ 退出码 0；`All checks passed!`（`impl/ruff.log`、`impl/ruff-exit.txt`）。
- `./.venv/Scripts/python.exe -m mypy src` → 退出码 1；`Found 6 errors in 4 files (checked 66 source files)`（`impl/mypy.log`、`impl/mypy-exit.txt`）。6 条全部为既有问题、与本单改动无关：`service/habit/decay.py:40`、`service/habit/engine.py:296`、`service/habit/engine.py:341`、`api/habit.py:395`、`api/tasks.py:348`（2 条）。本单新引入的 3 条类型问题在开发过程中已修正。

## 5. 测试与覆盖率（全部使用 `services/aicore/.venv` 的 python -m pytest）

### 5.1 定向测试（新增/受影响相关文件）

命令：

```
PYTHONUTF8=1 PYTHONIOENCODING=utf-8 ./.venv/Scripts/python.exe -m pytest \
  tests/unit/test_mock_object_store.py tests/unit/test_config_mock_store.py \
  tests/api/test_mock_oss.py tests/api/test_ocr_mock_chain.py \
  tests/integration/test_main_mock_store.py tests/integration/test_main_assembly.py \
  tests/unit/test_config.py tests/api/test_ocr_uploads.py
```

结果（`impl/pytest-targeted.log`、`impl/pytest-targeted-exit.txt`）：**210 passed, 14 deselected, 0 failed, 0 errors, 0 skipped, 退出码 0**（11.89s；14 deselected 为 addopts 的 `-m "not integration"` 所排除的集成用例，被点名的 `test_main_mock_store.py` 因路径显式传入而执行）。

### 5.2 全量（默认，排除 1 条既有挂起）

命令（日志原文首行为 `--deselect`）：

```
PYTHONUTF8=1 PYTHONIOENCODING=utf-8 ./.venv/Scripts/python.exe -m pytest \
  --deselect tests/unit/test_task_runner.py::test_transient_claim_failure_does_not_kill_the_loop
```

结果（`impl/pytest-full-default.log`、`impl/pytest-full-exit.txt`）：**1772 passed, 13 skipped, 72 deselected, 0 failed, 0 errors, 8 warnings, 退出码 0**（98.78s；collected = 1857，72 = addopts 的 71 条集成用例 + 1 条被排除的既有挂起用例）。

### 5.3 覆盖率（排除 2 条既有挂起）

命令：

```
PYTHONUTF8=1 PYTHONIOENCODING=utf-8 ./.venv/Scripts/python.exe -m pytest \
  --cov=aicore --cov-report=term-missing \
  --deselect tests/unit/test_task_runner.py::test_transient_claim_failure_does_not_kill_the_loop \
  --deselect tests/unit/test_task_runner.py::test_missing_handler_does_not_break_the_running_loop
```

结果（`impl/pytest-coverage.log`、`impl/pytest-coverage-exit.txt`）：**1771 passed, 13 skipped, 73 deselected, 0 failed, 0 errors, 退出码 0**；469.52s。

覆盖率（项目门槛 80%）：

- 合计：`TOTAL 3783 114 97%`；`Required test coverage of 80.0% reached. Total coverage: 96.99%`。
- 本单新增/改动关键模块实测：
  - `src/aicore/api/mock_oss.py`：92 语句，0 未覆盖，**100%**。
  - `src/aicore/service/mock_object_store.py`：85 语句，1 未覆盖，**99%**（missing 82）。
  - `src/aicore/core/config.py`：203 语句，1 未覆盖，**99%**（missing 768）。
  - `src/aicore/service/ocr_upload.py`：60 语句，1 未覆盖，**98%**（missing 155）。
  - `src/aicore/api/ocr.py`：92 语句，1 未覆盖，**99%**（missing 205）。

### 5.4 既有挂起用例（与 W154 无关，未修）

- 现象：默认全量下 `tests/unit/test_task_runner.py::test_transient_claim_failure_does_not_kill_the_loop` 挂起；覆盖率运行下 `tests/unit/test_task_runner.py::test_missing_handler_does_not_break_the_running_loop` 也自旋（无覆盖率的全量中该用例通过）。因此全量运行排除 1 条，覆盖率运行排除 2 条。
- 根因（代码未改，均为 HEAD 既有行为）：`src/aicore/core/task_runner.py:1260` 的 `_drain_inflight` 中 `await asyncio.gather(*tuple(self._inflight), return_exceptions=True)` 与 `task.add_done_callback(_settle)` 存在竞态；任务已 done 而回调尚未执行时，`gather` 不 yield，`while` 循环同步自旋占满 GIL。在 HEAD 未改动副本上同样复现。
- 证据：`impl/hang-evidence.txt`（主线程栈节选：`asyncio/tasks.py:820 _done_callback` ← `asyncio/tasks.py:862 gather` ← `task_runner.py:1260 _drain_inflight` ← `task_runner.py:988 run_forever` ← `pytest_asyncio`；以及覆盖率 `-vv` 日志停在第二条用例的末尾）。
- 处置：本单范围仅 OCR mock，未修该既有并发缺陷，也未改 `task_runner.py`；已登记为风险，建议另开工单。

## 6. aicore 重启证据（只重启 aicore；新进程保持运行）

- 启动方式：`.tmp` 临时脚本 `w154-restart-aicore.mjs`（已复制存证为 `impl/w154-restart-aicore.mjs`，7486 字节），等价复制 `scripts/handover/start-demo.mjs` 的 aicore env 组装与 detached 启动方式；仅在本次进程环境额外注入 `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:8083`。**未修改** `start-demo.mjs`、未落盘持久配置、未打印任何密钥；未使用真实云凭据。
- 停止旧进程：旧 aicore `state.pid=4072`（`startedAt=2026-12-20T01:59:18.065Z`，8083 监听子进程 1380）；`taskkill /PID 4072 /T /F` 后旧进程不存活（`oldStillAlive=false`），8083 端口释放。
- 新进程：`state.pid=14068`，`startedAt=2026-12-20T14:55:28.650Z`（本地 22:55:28），8083 监听子进程 `12588`（`127.0.0.1:8083`）；`GET http://127.0.0.1:8083/health` → **200**，响应 `{"status":"ok"}`。回执时再次核验：health=200、父 14068 / 子 12588 在运行、8083 由 12588 监听。
- 启动日志关键行（`impl/restart-evidence.json` 的 `aicoreStartupLogLines`，JSON 中中文转义；下列为还原后的消息正文）：
  - `--- 2026-12-20T14:55:27.740Z start aicore (W154 temp env: AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:8083) ---`
  - `INFO: Started server process [12588]`
  - WARNING `[告警：env-mock] env=dev 使用 mock 通道：模型能力为模拟实现，仅供开发与自测；生产（env=prod）会直接拒绝该组合`
  - INFO `mock 对象存储替身已启用（仅本机、单进程、重启即丢）：uploads 签发与 OCR 取图共用同一个 MockObjectStore 实例；这是本机 mock 闭环，不是真实 OSS`
  - WARNING `mock 闭环，不是真实 OSS：真实 OSS 接入前 F4 / G-1 仍开，并明确 MUST NOT 声称「图像上传已闭环」或给出真实 OSS 的验证结论`（此处按告警语义摘录，逐字原文见 `restart-evidence.json`）
  - INFO `任务执行器已启动，已注册处理器 1 个（并发上限 4、租约 30000ms、任务级重试上限 3、provider=mock、ocr 通道=已装配、图像源=MockObjectStore（本机 mock 替身、非真实 OSS、重启即丢））`
  - `INFO: Application startup complete.` / `INFO: Uvicorn running on http://127.0.0.1:8083 (Press CTRL+C to quit)`
  - `INFO: 127.0.0.1:3640 - "GET /health HTTP/1.1" 200 OK`
- 临时注入的 env 变量名（值不在此列出；密钥类不打印）：`AICORE_APP_NAME`、`AICORE_ENV`、`AICORE_LOG_LEVEL`、`AICORE_MYSQL_HOST`、`AICORE_MYSQL_PORT`、`AICORE_MYSQL_USER`、`AICORE_MYSQL_PASSWORD`、`AICORE_MYSQL_DATABASE`、`AICORE_MYSQL_POOL_SIZE`、`AICORE_MYSQL_MAX_OVERFLOW`、`AICORE_MYSQL_READONLY_HOST`、`AICORE_MYSQL_READONLY_PORT`、`AICORE_REDIS_HOST`、`AICORE_REDIS_PORT`、`AICORE_REDIS_DB`、`AICORE_PROVIDER`、`AICORE_DEEPSEEK_API_KEY`（空）、`AICORE_INTERNAL_TOKEN`、`AICORE_DAILY_QUOTA_PER_ACCOUNT`、`AICORE_DAILY_BUDGET_TOTAL`、`AICORE_MOCK_OBJECT_STORE_BASE_URL`、`PYTHONPATH`、`PYTHONUNBUFFERED`、`TMP`、`TEMP`、`TMPDIR`；启动参数 `-m uvicorn aicore.main:app --host 127.0.0.1 --port 8083`，工作目录 `services/aicore`。
- 回退方式（供验收窗口后恢复）：按原 `start-demo.mjs` 正常重启 aicore 即可移除本次临时 env（默认关闭，`AICORE_MOCK_OBJECT_STORE_BASE_URL` 未配置时行为与改动前一致）。

### 6.1 其他 8 服务与 H5 未变证据（`impl/restart-evidence.json` 的 before/after）

- 逐项对比（PID / 监听端口 / startedAt，前后一致）：
  - `acc` 13332 / 8080（监听 13332）；`gateway` 11220 / 8081（11220）；`assist` 8760 / 8082（监听子进程 14312）；`trade` 11608 / 8087（11608）；`delivery` 11852 / 8084（11852）；`profile` 8520 / 8088（8520）；`prod` 14120 / 8086（14120）；`cred` 6700 / 8085（6700）。
  - 仅 aicore 条目由 4072 / 8083 / startedAt 旧值变为 14068 / 8083 / `2026-12-20T14:55:28.650Z`；8083 监听由旧子进程 1380 变为新子进程 12588。其余 8 服务 PID、端口、监听进程逐项相同（`restart-evidence.json` 的 before/after 中 aicore 之外条目一致）。
- H5：`成果/06-启动包/h5/index.html` 前后均为 578426 字节、sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`；5173 均监听 `127.0.0.1`、PID 1436。未重新构建或改动 H5 产物。
- 未触碰 gateway / acc / cred / prod / profile / assist / trade / delivery、数据库数据、Redis、容器；未改 `services/aicore/.env`；未关闭/放宽鉴权、限流、验证码、CORS；未改 `docs/联调口径/*`、`apps/miniprogram`、H5 产物、`services/aicore/docs/openapi.yaml`、`OcrUploadTicket` 语义；未新建 openspec change；未改 tasks.md（4.2/4.3 仍为 `[ ]`）；未改 `scripts/handover/start-demo.mjs`、`成果/06-启动包/*`、W138 证据、P-42 历史。

## 7. 四条边界（本单未改变）

1. **真实 OSS 未接入**：当前只是本机 mock 对象存储替身（进程内、单进程、重启即丢）；F4 / G-1 仍开；未接真实云存储，未使用真实云凭据。
2. **真实视觉检测未接入**：脱敏检测器仍只认带 `aicore_redactions` 声明的专用 PNG；普通照片仍 `4003 redaction-declaration-missing`；未接真实人脸/车牌检测。
3. **识别为 mock 哈希模拟值**：`MockOcrProvider` 仍按 `imageKey+docType` 哈希造字段、不读图像字节；本次未实现/未验证真实 OCR 识别能力。
4. **仅本机 mock 口径、非真机**：启用条件限定 `env != prod`、`provider=mock`、http 回环基址；只在本次验收窗口对本机 aicore 进程临时注入，未在真机 App、真实对象存储或生产环境验证；无页面级复走。

## 8. 未做项与风险

- 未做页面级复走（由测试工程师另单执行）；未派 8.3b；未预测或判定 4.2 / 08 结论。
- 未接真实 OSS、未接真实视觉检测、未接真实 OCR 识别；未做真实云通道验证。
- 未改部署镜像/容器/Dockerfile；`services/aicore/deploy/Dockerfile` 为他人未跟踪文件，本单未动。新依赖仅安装进本机 venv 与 `pyproject.toml`，部署时需按既有流程重建镜像/安装依赖。
- mock 开关仅本次进程环境临时生效，不在持久配置中；aicore 若通过 `start-demo.mjs` 重启且未注入该变量，将回到默认关闭（现状行为）。mock 存储为内存态，进程重启数据即丢，不支持多 worker。
- 既有 `task_runner.py:1260 _drain_inflight` 并发缺陷（见 §5.4）：本单未修，可能使包含相关用例的全量/覆盖率命令行挂起；对应命令中已排除 1 或 2 条既有挂起用例并如实记录，需另开工单处理。
- `mypy src` 仍有 6 条既有无关错误（见 §4），退出码 1；ruff、doc-consistency、openspec validate、定向/全量/覆盖率 pytest 均退出码 0。
- 本次所有测试与重启均为单机、单进程；未在真机/多 worker/生产环境验证。

## 9. 证据文件清单（`docs/qa/w154-08-ocr-mock-20261220/impl/`）

- `REPORT.md`（本报告）
- `PLAN.md`（位于上一级目录，原样副本）
- `pip-install.log`（依赖安装输出）
- `pytest-targeted.log` / `pytest-targeted-exit.txt`（定向：210 passed / 14 deselected / exit 0）
- `pytest-full-default.log` / `pytest-full-exit.txt`（全量：1772 passed / 13 skipped / 72 deselected / exit 0）
- `pytest-coverage.log` / `pytest-coverage-exit.txt`（覆盖率：1771 passed / 13 skipped / 73 deselected / exit 0；总覆盖率 96.99%）
- `hang-evidence.txt`（既有挂起用例根因证据摘录）
- `ruff.log` / `ruff-exit.txt`、`mypy.log` / `mypy-exit.txt`
- `doc-consistency.log` / `doc-consistency-exit.txt`、`openspec-validate.log` / `openspec-validate-exit.txt`
- `restart-evidence.json`（重启前后快照、健康检查、启动日志行、H5 哈希）
- `w154-restart-aicore.mjs`（本次临时启动脚本副本，未修改 start-demo.mjs）
