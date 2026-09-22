# R2 只读取证：图像脱敏前置 与 图像来源（M1 现实）

- 工作区：`D:\progrom\.worktrees\aicore-architecture`（分支 `feature/aicore-ocr-k01`，基线 HEAD `2a9d6dd`）
- 取证方式：只读。MUST NOT 修改任何代码或文档。本文为唯一新增文件。
- 纪律：每条结论带 `文件:行号`；关键片段逐字引用。找不到即写「文档未规定」/「代码里没有」，MUST NOT 猜测。
- 分类标记：【权威文档】/【代码现状】/【不一致】/【未规定】

---

# A. 脱敏的权威口径

## A1. 「图像脱敏前置」的全部权威表述（逐字）

### A1.1 `openspec/changes/implement-aicore-service/specs/ai-core-service/spec.md`（权威源）

需求「图像脱敏前置与数据合规」正文，`spec.md:84-86`：

> ### Requirement: 图像脱敏前置与数据合规
>
> 图像 MUST 在离开平台前完成脱敏（去除无关人脸、车牌等个人信息），脱敏 MUST NOT 被跳过或降级。送往云视觉 API 的图像 MUST 处于已签署的数据合规协议之下（不用于训练、数据不出域或按协议留存）。合规协议状态 MUST 可被核对，未取得协议时系统 MUST NOT 调用该通道。

Scenario 1，`spec.md:88-91`：

> #### Scenario: 脱敏后方可对外调用
>
> - **WHEN** 图像被送往外部视觉通道
> - **THEN** 该图像已完成脱敏，且日志与审计中不留存脱敏前的原始图像

Scenario 2，`spec.md:93-96`：

> #### Scenario: 无合规协议不得调用
>
> - **WHEN** 某外部通道的数据合规协议未生效或已过期
> - **THEN** 系统拒绝调用该通道并告警，不以外发图像的方式继续处理

相邻两条同域需求（同属「离开平台/不回流」红线）：
- `spec.md:98-100`：「人工复核结论与纠错语料 MUST 只用于平台自调优，MUST NOT 回流至第三方模型训练。纠错回流语料 MUST 只保留脱敏后的字段值，MUST NOT 存储原始证件图像。系统 MUST NOT 以任何形式向外部模型供应商上传用户数据以改进其模型。」
- `spec.md:107-110`（Scenario 纠错语料仅存脱敏字段值）：「**THEN** 系统只落库脱敏后的 AI 原值与人工真值，不落原始证件图像」
- `spec.md:231`：「日志 MUST NOT 记录原始图像或未脱敏的证件字段。」
- `spec.md:243-246`（Scenario 日志不含未脱敏数据）：「**THEN** 日志中不出现原始图像内容与未脱敏的证件字段值」

### A1.2 `openspec/changes/implement-aicore-service/design.md`（决策）

D4 全文，`design.md:60-66`：

> ### D4：图像脱敏作为不可跳过的前置阶段，脱敏失败即拒绝外发
>
> **选择**：Provider 调用前必经 `service/desensitize` 阶段（人脸 / 车牌检测后区域覆盖或不可逆处理）。该阶段产出脱敏后对象并**不回写原图**；若脱敏失败或超时，任务直接转人工复核（`4003` / `MANUAL_REVIEW`），**不得以「脱敏失败但先发出去」的方式继续**。
>
> **为什么**：R-03/R-05 要求图像脱敏前置。工程上最容易出错的地方是「脱敏失败时为了不阻塞业务而放行」——这在代码里表现为一个 try/except 的降级分支。本决策把它明确为**失败即拒绝**，并在用例中固定该行为，使合规边界不随开发便利性漂移。
>
> **已考虑的备选**：① 由前端上传时脱敏——前端不可信（可绕过），且无法审计；② 交给云视觉 API 侧脱敏——数据已经出域，红线不满足。均否。

D1 中「脱敏前置」作为分层理由，`design.md:38`：

> 分层的真正理由是本服务有**两类不可混淆的边界**：Provider 是对外调用边界（决定合规与成本），repository 是自有库边界（决定数据归属）。把两者分开，才能让「脱敏前置」「不回流第三方」这类约束落在单一位置可审计。

结构禁止项（规则 6），`design.md:171`：

> 6. `service/desensitize.py` 与 `service/verdict.py` MUST NOT 出现「异常后继续执行」的降级分支——分别承接 D4（脱敏失败即拒绝）与 D5（无人工结论不回写）。

`design.md:173`：

> **为什么把规则做成检查**：本服务最容易退化的不是功能而是边界——「顺手在路由里查一下库」或「脱敏失败先放行」这类改动单看都合理，累积起来就是合规事故。规则可执行，才不会随开发便利性漂移。

并发模型（CPU 密集下线程池），`design.md:200-206`：

> | 图像解码、脱敏处理、哈希与存证计算 | 线程池（`run_in_executor`） | CPU 密集，留在事件循环会阻塞全服务 |
> …
> **为什么 CPU 密集必须下线程池**：图像脱敏是 M1 最重的计算（解码 + 检测 + 重绘）。若在协程内直接调用，一次脱敏就会卡住整个事件循环，使同一实例上所有任务受理与轮询一起变慢——表现为「并发数不高但 P95 爆表」。这条同时是 NFR「AI 类 P95 ≤3s」能否守住的前提，故必须显式定档并有用例约束（断言重活不在事件循环内执行）。

风险登记，`design.md:305`：

> - **[脱敏能力受限于检测精度（人脸 / 车牌漏检）]** → 脱敏失败即拒绝外发（D4）；同时把「脱敏后仍含人脸 / 车牌」加入抽样人工复核检查项，作为持续发现手段。

`design.md:312`：

> - **[CPU 密集任务阻塞事件循环导致 P95 恶化]** → 图像脱敏与哈希计算强制走线程池，并以用具例断言重活不在事件循环内执行；这条同时是 NFR「AI 类 P95 ≤3s」能否守住的前提。

落地序，`design.md:324`：

> 4. **落 OCR**：`POST /aicore/ocr` + 脱敏前置 + OCR 通道 + 有效期 / 类目比对 + 失败转人工；补 `ocr_correction` 纠错回流与评估集回归。

### A1.3 `services/aicore/docs/README.md`

§2 平台红线约束，`README.md:23-25`：

> - **平台红线约束（本服务需强落地）**：
>   - R-05 / C8 AI 只标记不决策——任何执法 / 处罚 / 公示动作必须人工确认；图像脱敏 / 加密 / 审计；云视觉不用于训练；复核不回流第三方；
>   - R-03 数据分级授权——图像脱敏（去人脸 / 车牌）。

§2 前置条件，`README.md:21-22`：

>   - 平台已接入模型服务（DeepSeek / 视觉云，密钥经 KMS）；图像脱敏前置；
>   - 视觉云签数据合规协议（不用于训练）。

§4.2 数据合规，`README.md:77`：

> - **数据合规（R-05）**：图像脱敏前置（去人脸 / 车牌）；数据不出域；云视觉不用于训练；复核结果只用于平台调优、不回流第三方；**纠错回流语料仅存脱敏字段值、不存原始证件图像**。

§3 视觉合规审核状态机（M2），`README.md:15`：

> - **核心状态机**：视觉合规审核（上传 → 脱敏 → 云视觉分析 → 置信度分级高 / 中 / 低 → 人工复核 / 一键核查单 / 归档）。

### A1.4 `services/aicore/docs/er.md`（凡提到脱敏处）

- `er.md:117`（`vision_qa_log.image_key` 注释）：「图像OSS对象键,服务端脱敏后送视觉模型」
- `er.md:141`（ER 图注）：「`image_keys` 仅存 OSS 对象键,原始图像不落 AICORE（R-05 脱敏前置、数据不出域）」
- `er.md:159`（辅助结构表）：「图像对象（imageKey 所指） | OSS（仅存对象键） | 原始图像前端直传，服务端脱敏后送视觉模型」
- `er.md:171-172`（**§3 关键设计约定**·数据合规 / 敏感数据）：
  > - **数据合规**：图像脱敏前置（去人脸/车牌）后才送云视觉；数据不出域；云视觉签数据合规协议、不用于训练；复核结果只用于平台调优、不回流第三方；图像仅存 OSS 对象键，原始图像不落 AICORE 库。
  > - **敏感数据**：不存原始图像/证件明文；识别值仅存脱敏结果（如 911301\*\*\*\*\*\*\*\*1234）；商户名/复核人脱敏展示（如 张\*饭馆、王\*员）。
- `er.md:179`（审计）：「审计日志 ≥6 个月 WORM/哈希链（平台基线），内容脱敏。」
- `er.md:302`（§5.7 待标定项·已定档）：「| 图像留存周期 | ✅ 已定（2026-09-11）：**原图 180 天 / 脱敏缩略图 30 天**（违规证据原图 180 天 / 正常样本脱敏缩略 30 天，合规确认） | 已定档 |」
- `er.md:317`（§6 通用约定）：「…本服务无金额字段；不存原始图像/证件明文（识别值仅存脱敏结果，图像仅存 OSS 对象键）；…」
- `er.md:340`（`ocr_result.fields_json`）：「结构化提取字段；OcrField = {fieldName, value(脱敏), confidence(0~1)}」
- `er.md:354-355`（`ocr_correction.ai_value` / `human_value`）：「AI 原值（**脱敏**，如 911301\*\*\*\*\*\*\*\*1234）」「人工修正值（**脱敏**，作为该字段的 ground truth）」
- `er.md:360`：「纠错语料为脱敏后的字段值，不含原始证件图像。」
- `er.md:372`（§6.4 `vision_review.image_keys_json`）：「图像 OSS 对象键（1~9 张），预览走签名 URL」
- `er.md:439`（§6.9 `vision_qa_log.image_key`）：「图像 OSS 对象键（服务端脱敏后送视觉模型）」
- `er.md:454`：「OSS 对象（imageKey） | 图像 | 原始图像前端直传；AICORE 仅存对象键；脱敏后送视觉模型」
- `er.md:472` / `:482` / `:493`：「不存证件/人脸原始数据；result 内容脱敏输出」/「识别值仅存脱敏结果（如 911301\*\*\*\*\*\*\*\*1234）；仅预审结论」/「`ai_value` / `human_value` 均为**脱敏后**字段值（不存原始证件明文、不存图像）」
- `er.md:499` / `:503` / `:513` / `:524` / `:534` / `:544` / `:554`：M2 各表的「安全」行，含「图像仅 OSS 键」「bbox 归一化坐标不含敏感数据」「图像服务端脱敏后送视觉模型；不落原始图像」等。

### A1.5 `openspec/changes/implement-aicore-service/tasks.md` 5.1 与其下方的「口径更正」登记行

Task 5.1 原句，`tasks.md:61`：

> - [ ] 5.1 实现图像脱敏前置阶段（人脸 / 车牌检测后不可逆处理，产出脱敏后对象；**脱敏失败或超时即拒绝外发**，任务转 `MANUAL_REVIEW` + `4003`，不得放行原图）【R-03/R-05】；验证：正常脱敏用例、脱敏超时拒绝用例、以及「脱敏失败时 Provider 未被调用」的断言用例全部通过

紧随其后的口径更正行，`tasks.md:62`（**逐字**）：

>   - **口径更正（2026-09-20，按既有裁定执行；原句保留不删，便于追溯当时措辞）**：本行「任务转 `MANUAL_REVIEW` + `4003`」与用户 2026-09-20 裁定 **(a)** 冲突，**以裁定 (a) 为准**：M1 的失败终态**只有 `FAILED`**，`4003` 是它的 `error_code`（「已转人工」是 `4003` 这个码**自带的语义**，`er.md:26`/`:329` 两处都把 `error_code` 定义为 FAILED 业务码），「人工复核队列」= 运维按 `WHERE status='FAILED' AND error_code='4003'` 的查询视图；`MANUAL_REVIEW` 作为第四态保留在枚举与状态机里、**M1 无触发者**（守 `tests/structural/test_no_manual_review_writes.py`，该判据 Task 4.11 建立）。故 5.1 的落地形态是：脱敏失败/超时 → **拒绝外发** + 任务置 `FAILED` + `error_code='4003'`；**MUST NOT** 写 `MANUAL_REVIEW`。（⑤ `needsManualReview=true` 见 5.5，那是**响应字段**，与本条的状态口径是两件事。）

同文件两条与脱敏直接相关的登记行：
- `tasks.md:46`（4.8 已勾选）：「落实 CPU 密集任务下线程池（图像解码、脱敏处理、哈希存证计算走 `run_in_executor`，**不得在事件循环内执行**）…」
- `tasks.md:48`（4.8 的缓期登记）：「`run_cpu_bound`（`src/aicore/core/task_runner.py`）在 `src/` 下**零调用点**（唯一出现处是它自己的定义与文档）⇒ CPU 密集链路（图像解码 / 脱敏 / 哈希存证）**本阶段根本没接上**：做这些的 OCR 处理器属**第 5 组 K-01**…故 4.8 的结论是「机制已就位、接入未发生」，MUST NOT 读成「CPU 密集路径已被验证」。」

### A1.6 契约侧（接口唯一可手改源）对脱敏的表述

`services/aicore/docs/openapi.yaml:50-51`（`POST /aicore/ocr` 描述）：

> 经营端上传预审 + 监管端核验双端复用。imageKey 为前端 OSS 直传后的对象键，图像服务端脱敏（去人脸/车牌）
> 后送 OCR 通道，识别结果仅预审、人工核验兜底（C8）。

### A1.7 代码侧对脱敏的既有落点（现状，非规定）

【代码现状】`src/aicore/service/desensitize.py` 全文 9 行，**无任何算法**（逐字）：

> """图像脱敏前置阶段。
>
> 【合规红线 D4 / R-03】脱敏失败或超时 MUST 拒绝外发，MUST NOT 出现「异常后继续执行」
> 的降级分支——本文件受 tests/structural/test_source_guards.py 的 AST 扫描强制。
> 确需吞掉异常时，必须在该 except 行加 `# ai-allow-swallow: <理由>` 显式豁免（理由必填）。
> 兼容写法 `# noqa: ai-allow-swallow: <理由>` 同样被接受，但会让 ruff 报 noqa 指令告警，新代码用前者。
>
> 第 4 组实现具体算法；本任务仅建文件以保证结构检查从第一天起生效。
> """

【不一致（轻）】该 docstring 自述「第 4 组实现具体算法」，但第 4 组并未实现（`tasks.md:48` 的缓期登记自认「接入未发生」）；`desensitize.py` 至今仍是空壳。

### A1.8 上游需求/设计文档中的脱敏表述（见 A4，此处先列锚点）

- `docs/需求调研/核心成果/29-AI能力中心需求.md:29`、`:43`、`:46`、`:83`
- `docs/design/产品设计文档.md:1623`（§7.9）、`:1104-1108`（§5.12.1.3 K1）、`:1832`

---

## A2. 文档有没有规定脱敏的实现方式 / 检测器 / 算法 / 第三方库？

| 问题 | 结论 | 出处与逐字 |
|---|---|---|
| 规定了什么处理动作 | **规定了**：人脸 / 车牌检测后「区域覆盖**或**不可逆处理」 | `design.md:62`：「Provider 调用前必经 `service/desensitize` 阶段（人脸 / 车牌检测后区域覆盖或不可逆处理）」 |
| 规定的处理动作（tasks 侧措辞） | **只写「不可逆处理」**，未提「区域覆盖」选项 | `tasks.md:61`：「人脸 / 车牌检测后不可逆处理，产出脱敏后对象」 |
| 是否规定必须用人脸检测**模型** | **未规定**。文档只写「人脸 / 车牌检测」这一动作，未指定模型/服务/供应商 | `design.md:62`、`tasks.md:61`、`spec.md:86` 三处均无模型/服务名 |
| 是否规定检测器选型 / 是否复用外部 API | **未规定** | 全仓 grep 无 `detector`/`检测器` 的规范表述（仅 `tests/unit/test_envelope.py:622/:674` 有同名但语义无关的「手工拼装检测器」用例） |
| 是否规定具体算法 / 阈值 / 精度门槛 | **未规定**。D4 的风险项只把漏检作为**已接受风险**，落到「抽样人工复核」而非精度门槛 | `design.md:305`：「**[脱敏能力受限于检测精度（人脸 / 车牌漏检）]** → 脱敏失败即拒绝外发（D4）；同时把「脱敏后仍含人脸 / 车牌」加入抽样人工复核检查项，作为持续发现手段。」 |
| 是否规定第三方库 | **未规定**。`pyproject.toml` 里有 `pillow`（见 B8），但任何权威文档都没有把它（或别的库）指定为脱敏实现载体 | `spec.md:84-96`、`design.md:60-66`、`tasks.md:61` 均无库名 |
| 「允许区域覆盖」是否被允许 | **被允许**（D4 明写「区域覆盖**或**不可逆处理」）；但 tasks 5.1 的措辞只留「不可逆处理」，两者宽严不一 | `design.md:62` vs `tasks.md:61` |
| 「不可逆处理」的定义 | **未规定** | 全仓无定义 |
| 「降级」的定义（spec 说 MUST NOT 降级） | **未规定** | `spec.md:86`：「脱敏 MUST NOT 被跳过或降级。」无「降级」判据 |
| 脱敏应在哪一层实现（单一位置） | **有原则性表述**，但不是算法规定 | `design.md:38`：「才能让「脱敏前置」「不回流第三方」这类约束落在单一位置可审计」；`design.md:171` 把落点钉在 `service/desensitize.py` |

**结论**：除 `design.md:62` 的「人脸 / 车牌检测后区域覆盖或不可逆处理」这一句之外，**不存在更具体的实现要求**——没有检测器选型、没有算法、没有阈值、没有第三方库规定、没有覆盖形状规定。

---

## A3. 「脱敏失败或超时即拒绝外发」给了什么**可判定**判据？超时值有没有出处？

### A3.1 可判定判据（逐条）

| 判据 | 性质 | 出处与逐字 |
|---|---|---|
| 终态：任务置 `FAILED` + `error_code='4003'` | **可判定**（库表可查） | `tasks.md:62`：「脱敏失败/超时 → **拒绝外发** + 任务置 `FAILED` + `error_code='4003'`；**MUST NOT** 写 `MANUAL_REVIEW`」；`er.md:329`：「error_code … FAILED 业务码：4003 通道失败已转人工 / 5002 依赖超时」 |
| MUST NOT 出现「异常后继续执行」的降级分支 | **可机械判定**（AST 扫描） | `design.md:171`（规则 6）；`tests/structural/test_source_guards.py:41`（受检文件）、`:73-90`（判定实现） |
| 「脱敏失败时 Provider 未被调用」 | **可判定**（用例断言） | `tasks.md:61` 验证项逐字：「以及「脱敏失败时 Provider 未被调用」的断言用例全部通过」 |
| 「脱敏超时拒绝用例」 | **被要求存在**，但超时如何构造未规定 | `tasks.md:61` 验证项逐字：「正常脱敏用例、脱敏超时拒绝用例」 |
| 「不得放行原图」 | **原则性**，无独立机械判据 | `tasks.md:61`：「不得放行原图」；`design.md:62`：「**不得以「脱敏失败但先发出去」的方式继续**」 |
| 脱敏产物「不回写原图」 | **原则性** | `design.md:62`：「该阶段产出脱敏后对象并**不回写原图**」 |
| 合规协议状态「MUST 可被核对」 | **有代码载体** | `spec.md:86`；`provider/cloud_ocr.py:92`：`COMPLIANCE_READY: bool = False`；`cloud_ocr.py:326-329` 的 `[合规门]` 拒绝分支 |

### A3.2 超时值：**未规定**

| 问题 | 结论 | 依据 |
|---|---|---|
| 脱敏是否有专属超时配置字段 | **代码里没有** | `core/config.py` 全文 645 行无任何 desensitize/脱敏/timeout 字段（见 B9）；全仓 grep `desensitize_timeout` **零命中**。`脱敏超时` 四字**仅**出现在 `tasks.md:61` 的**验证项**里（「脱敏超时拒绝用例」），是**验收要求**、**不是取值**——除该处与本文件外全仓再无命中 |
| 文档有没有给脱敏超时数字 | **未规定** | `design.md:60-66`、`tasks.md:61-62`、`spec.md:84-96`、`README.md:77`、`er.md` 相关行均无数字 |
| 可否复用 `ai_call_timeout_s`（默认 5.0s） | **无出处支持**。该字段自己的 docstring 把它限定为「**单次模型调用**超时」，出处是《高并发架构演进设计》的 AI 5s | `core/config.py:362-370`：「`ai_call_timeout_s: float = Field(default=5.0, gt=0)` / 单次模型调用超时（秒）。出处：`docs/design/高并发架构演进设计.md:317`「超时分级 | 第三方支付 3s / **AI 5s** / 短信 2s / 内部服务 1s ★」」 |
| 任务级超时 | **有机制**：`TaskHandler.timeout_s()`（`core/task_runner.py:456`）与 `_declared_timeout_s`（`:1068`），但那是任务级、不是脱敏级 | `tasks.md:44`（4.6 已勾选）：「…并声明结果结构、超时、是否可重试…」 |

### A3.3 超时的**错误码**：文档之间不一致（见「冲突」清单第 1 条）

- D4/5.1 把「脱敏失败**或超时**」统一归 `4003`：`design.md:62`、`tasks.md:61`、`tasks.md:62`。
- 但 `spec.md:82` 与 `spec.md:227` 规定「依赖调用超时」→ `5002`；`tasks.md:41` 的口径更正更把它拔高为通则：「**超时 / 熔断终码 = `5002`**；`4003` 只留给「等到了失败」（通道确实返回失败）」。
- `spec.md:72` 逐字：「依赖调用超时 MUST 与通道失败区分标识，返回 `5002`。」`spec.md:227`：「后者返回 `5002`」。
- **脱敏是本地 CPU 计算、不是外部依赖调用**，故 `5002` 是否适用于「脱敏超时」**文档没有裁定**。`tasks.md:62` 的口径更正只改掉了 `MANUAL_REVIEW` 一项，**未更正超时码**。

---

## A4. 更上游的需求 / 设计文档

仓库内**确实找到**，且能定位到脱敏表述：

### A4.1 `docs/需求调研/核心成果/29-AI能力中心需求.md`

- `:29`（K1 关键流程，代码块内）：
  > `→ 图像预处理（压缩/脱敏：去除人脸/车牌等无关信息）`
- `:43`（§4 合规与决策边界·红线 2）：
  > 2. **图像数据合规**：监管图像属敏感数据 —— 上传脱敏（去除无关人脸/车牌）、加密存储、访问审计、留存周期受控;**云视觉 API 签数据合规协议（图像不用于训练、数据不出域或按协议留存）**,与 DeepSeek 对话数据口径一致
- `:46`（红线 5）：「5. **未成年人/隐私**：图像中若含无关个人信息,一律脱敏后处理」
- `:83`（风险表）：「| 图像数据出域（云视觉 API） | 合规协议（不训练/不出域或短期留存）+ 脱敏前置;备选 DeepSeek-VL 私有化（完全不出域） |」

**注意**：`:29` 把脱敏放在 **K1（监管端视觉合规审核）**流程里，作为「图像预处理」的一环；**K2（证照 OCR）流程未在该文件里写脱敏**（`:19` 的 K2 行只写「上传后自动提取字段、比对有效期/类目」）。该文件**没有**实现方式/检测器/算法/库的规定。

### A4.2 `docs/design/产品设计文档.md`（PDD）

- `:1623`（§7.9 AI 辅助边界（K））：
  > | 7.9 | AI 辅助边界（K） | **AI 只标记不决策**（执法/处罚/公示必须人工确认）;图像脱敏（去无关人脸/车牌）+ 加密 + 审计;云视觉 API 签数据合规协议（不用于训练、图像数据合规口径与对话一致）;复核结果只调平台阈值,不回流第三方模型训练;置信度分级（高≥0.9/中 0.7~0.9/低<0.7,可调） | AC-C8 |
- `:1104-1108`（§5.12.1.3 视觉合规审核工作台【M2】）：
  > - **前置条件**：监管人员上传原材料/证照/抽检图像;图像脱敏前置。
  > - **操作流程**：
  >   1. 用户（监管）上传巡检图;
  >   2. 系统脱敏（去人脸/车牌）后云视觉分析;
- `:1832`（待评审事项汇总·云视觉 API 合规）：
  > | 云视觉 API 合规（K） | 图像数据出域 + 误判责任 | ✅ 已评审（签数据合规协议（不用于训练）+ 图像脱敏前置;**AI 只辅助不决策（人工复核兜底）**;通义VL/GLM-4V 先小样测评;备选 DeepSeek-VL 私有化） | 已完成（协议:M2 前签署） |
- `:1398`（AI 能力映射）：「| 云视觉 API | 图像理解/OCR | K1 视觉审核 / K2 证照 OCR / K3 图像问答（**图像脱敏后调用**） | AI 能力中心 AICORE（**Python**,§3） | M1 OCR 基础 / M2 工作台 |」
- `:1730`（安全）：「展示/日志:脱敏输出（138****）、日志禁记明文密钥与敏感字段、对话脱敏前置（复用 J 脱敏组件,专项 §6）。」
- `:1749`（日志规范）：「…脱敏规则与 J 助手脱敏组件共用一套（**正则 + 实体识别**）。」
- `:216-224`（§4.3 数据分级与脱敏）——但该节整节讲的是**文本/字段级**展示脱敏（L1/L2/L3、`138****`），**不是图像脱敏**。

**注意（重要的分辨率事实）**：PDD §5.12.1.2「证照 OCR 自动核验」（`:1090-1100`，即 K-01）**通篇没有提脱敏**——其「异常处理」只写：「OCR 识别失败 → 转人工核验;图像模糊 → 提示重传;结果仅预审、人工核验兜底。」（`:1100`）。脱敏在 PDD 里只出现在 **K1（`:1104-1108`）** 与 **§7.9 通则（`:1623`）**。

**上游文档也没有实现层规定**：PDD 与 29-AI能力中心需求.md 均**未**规定检测器、算法、第三方库、超时值。PDD `:1749` 提到的「正则 + 实体识别」是**J 助手文本脱敏组件**的口径，**不是**图像脱敏的算法规定。

### A4.3 其他被 README 引为口径源的文件

`README.md:84-88` 列出的上游口径源（PRD §5.13、PDD v1.19 各节、《微服务边界与职责基准》v2.0 §2.12）——本仓库内**未找到**这些独立文件本体（`docs/` 下无 PRD/PDD 基线之外的分册；PDD 即 `docs/design/产品设计文档.md`）。故**未在仓库中找到**《微服务边界与职责基准》v2.0 全文，其 §2.12 / §4.16-C16 只能经 `README.md:86`、`design.md:86` 的**转述**引用，MUST NOT 视为已核对原文。

---

# B. 图像从哪来（M1 的现实）

## B5. 契约里 `imageKey` 的逐字定义

`services/aicore/docs/openapi.yaml:702-713`：

>     OcrRequest:
>       type: object
>       required: [imageKey, docType]
>       properties:
>         imageKey:
>           type: string
>           description: 证照图像 OSS 对象键（前端 OSS 直传后回传）
>           example: cert/oss/2026/01/abc123.jpg
>         docType:
>           $ref: '#/components/schemas/DocType'
>         scene:
>           $ref: '#/components/schemas/OcrScene'

**结论**：`imageKey` 是 **OSS 对象键（字符串）**，不是密钥、不是 URL、不是字节。契约只声明 `type: string`（无 `minLength`、无格式约束）。旁证：
- `openapi.yaml:50`：「imageKey 为前端 OSS 直传后的对象键」
- `api/ocr.py:156-167`（`require_image_key`）：只判 `None`；docstring 逐字「**空串不在这里拒**——`openapi.yaml` 对该字段只声明 `type: string`、没有 `minLength`，擅自收紧属于改契约」；错误消息「缺少必填字段 imageKey（证照图像 OSS 对象键）」
- **【未规定/缺口】**：`er.md` 的 `ai_task`（`:319-333`）与 `ocr_result`（`:335-345`）**都没有 image_key 列**——即 M1 契约里 `imageKey` **不落库**。全仓 `er.md` 里带图像对象键的表**只有两张，且都是 M2**：`vision_review.image_keys_json`（`er.md:372`，ER 图 `:61`：「图像OSS对象键1~9张,预览走签名URL」）与 `vision_qa_log.image_key`（`er.md:117`）。**反例（不可推断为有）**：`kitchen_anomaly`（§6.7，`:405-419`）只有 `stream_id`，**无** image_key 列；`risk_predict_result`（§6.8，`:421-431`）**无**任何图像字段——`er.md:534`/`:554` 提到「帧图像仅 OSS 键」「图像服务端脱敏后送视觉模型」是 **§7 的安全叙述**，不是列定义。

## B6. `provider/base.py` 的逐字签名

### OcrProvider（`provider/base.py:108-132`）

```python
@runtime_checkable
class OcrProvider(Protocol):
    """证照 OCR 通道（云 OCR / 轻量 OCR）。"""

    name: str
    model_version: str
    prompt_version: str

    async def recognize(
        self,
        *,
        image_key: str,
        doc_type: str,
        timeout_s: float,
    ) -> ProviderResult:
        """识别证照，返回 `ProviderResult.fields`（`tuple[OcrField, ...]`）。

        值 MUST 已脱敏（`er.md` §6.2 `fields_json`：「value(脱敏)」）；
        字段名用 openapi.yaml `OcrField` 的约定（`fieldName` / `value` / `confidence`）。
        """
        ...

    def model_meta(self) -> dict[str, Any]:
        """同上。"""
        ...
```

### TextProvider（`provider/base.py:41-76`，对比用）

```python
    async def complete(
        self,
        *,
        prompt: str,
        payload: Mapping[str, Any],
        timeout_s: float,
    ) -> ProviderResult:
        """文本补全。失败 MUST 抛 `provider/errors.py` 的异常，MUST NOT 返回空结果。"""
```

### VisionProvider（`provider/base.py:79-105`，对比用）

```python
    async def analyze(
        self,
        *,
        image_key: str,
        labels: list[str],
        timeout_s: float,
    ) -> ProviderResult:
        """按 `labels` 检测图像标记。

        `image_key` 是**对象存储键**而非图像字节：spec.md:90-91 要求「日志与审计中
        不留存脱敏前的原始图像」，传键让通道实现自取，图像字节不经过本层签名。
        **MUST 只接收已完成脱敏的对象**——该前置由 `service/desensitize.py` 承担，
        本层不校验（校验放这里等于给「跳过脱敏」留了一个可以通过的入口）。
        """
```

**结论（逐条回答）**：
1. **它吃的是 `image_key` 字符串，不是图像字节、也不是图像对象。** 三个通道全部以 `image_key: str` / `prompt` 这类**名义值**入参，签名里**没有任何 bytes / BufferedIOBase / Image / ndarray**。
2. `OcrProvider` **只有** `recognize` + `model_meta` 两个方法，外加 3 个属性 `name` / `model_version` / `prompt_version`。
3. 全部为**入参 keyword-only**（`*` 之后），含 `timeout_s: float`（必填）。
4. 返回类型统一是 `ProviderResult`（`provider/results.py`）；OCR 载荷是 `ProviderResult.fields`（`tuple[OcrField, ...]`）。
5. **MUST NOT 返回空结果**是失败语义：`base.py:66`「失败 MUST 抛 `provider/errors.py` 的异常，MUST NOT 返回空结果」。
6. **脱敏不由 Provider 层校验**（`base.py:98-99` 逐字）：「**MUST 只接收已完成脱敏的对象**——该前置由 `service/desensitize.py` 承担，本层不校验（校验放这里等于给「跳过脱敏」留了一个可以通过的入口）」。

## B7. `provider/mock.py` 的 OCR 实现

| 项 | 内容 | 出处 |
|---|---|---|
| 类 | `MockOcrProvider(_MockProviderBase)` | `mock.py:494` |
| 类属性 | `model_version = "mock-ocr-v1"`；`channel = "OCR"`；继承 `name = MOCK_PROVIDER_NAME = "mock"`、`prompt_version = "mock-prompt-v1"` | `mock.py:497-498`、`:317-321`、`:66`、`:79` |
| 构造参数 | 继承自 `_MockProviderBase.__init__(self, script: MockScript \| None = None, sleep: SleepFn \| None = None)` | `mock.py:323-336` |
| `recognize` 入参 | `async def recognize(self, *, image_key: str, doc_type: str, timeout_s: float) -> ProviderResult` | `mock.py:500-506` |
| 返回结构 | `ProviderResult(identity=..., fields=tuple[OcrField, ...], confidence=float)` | `mock.py:518-530` |
| `OcrField` 三元组 | `OcrField(fieldName=name, value=_masked_value(name, digest), confidence=_confidence(...))` ——**值恒为脱敏形态**（中间打星号） | `mock.py:519-523`、`:256-299` |
| `empty` 故障时 | 返回 `ProviderResult(identity=..., fields=(), confidence=None)`（**空元组**，非 `None`） | `mock.py:514-515` |

**它是否要求真实图像？→ 不要求。**【代码现状】`recognize` 对图像的唯一使用是把 `image_key` 当**哈希输入字符串**：

`mock.py:516`：
> `digest = _digest(image_key=image_key, doc_type=doc_type)`

即：**Mock 通道只读 `image_key` 这个字符串本身，从不读取 OSS、从不解码图像、不依赖任何字节**。字段集由 `doc_type` 决定（`mock.py:202-233`），字段值由 sha256 摘要派生（`mock.py:95-130`）。docstring 亦自述「确定性、可离线：产出只由入参派生，零延迟、零故障、零网络」（`mock.py:6`）。

【旁证·Mock 不接护栏且不碰网络】`selector.py:159-161`：「`mock` 槽位**不接**护栏（不传 `breaker` / `config`）：Mock 是零网络、零故障的确定性实现」。

## B8. `pyproject.toml` 依赖清单里的 OSS / 图像处理库

`pyproject.toml:10-29`（`[project].dependencies`）**逐条**：

| # | 依赖与版本约束 | 行号 | 与脱敏/图像/OSS 的关系 |
|---|---|---|---|
| 1 | `fastapi>=0.141` | `:11` | 无关 |
| 2 | `starlette>=1.6,<2` | `:17` | 无关 |
| 3 | `uvicorn[standard]>=0.53` | `:18` | 无关 |
| 4 | `pydantic>=2.13` | `:19` | 无关 |
| 5 | `pydantic-settings>=2.15` | `:20` | 无关 |
| 6 | `sqlalchemy>=2.0.54` | `:21` | 无关 |
| 7 | `pymysql>=1.2` | `:22` | 无关 |
| 8 | `redis>=8.1` | `:23` | 无关 |
| 9 | `httpx>=0.28` | `:24` | 出向 HTTP（provider 层用） |
| 10 | `alembic>=1.20` | `:25` | 无关 |
| 11 | `structlog>=24.0` | `:26` | 无关 |
| 12 | `cryptography>=50.0` | `:27` | 加密原语（非图像） |
| 13 | **`pillow>=12.3`** | **`:28`** | **唯一的图像处理库**（Pillow） |

`[project.optional-dependencies].dev`（`:31-46`）：`pytest>=9.1`、`pytest-asyncio>=1.4`、`pytest-cov>=7.1`、`import-linter>=2.15`、`ruff>=0.16`、`mypy>=2.3`、`anyio>=4.15`、`pyyaml>=6.0` —— 均与图像/OSS 无关。

**逐条回答**：
- **OSS / MinIO / 对象存储 SDK：没有。** 依赖清单里**没有** `boto3` / `minio` / `oss2` / `aliyun-python-sdk-oss` / `s3fs` / `aiobotocore` / 任何对象存储客户端。
- **图像处理库：有 1 个** —— `pillow>=12.3`（`pyproject.toml:28`）。
- **opencv：没有。** 无 `opencv-python` / `opencv-contrib-python` / `headless` 变体。
- **人脸 / 车牌检测库：没有。** 无 `insightface` / `face_recognition` / `dlib` / `mediapipe` / `ultralytics` / `paddleocr` / `paddlepaddle` / `onnxruntime` / `torch` / `tensorflow` 等。
- **数值/数组库：没有。** 无 `numpy` / `scipy` / `scikit-image`。
- 【旁证】`[tool.coverage.run].omit`（`:130`）把 `provider/deepseek.py` / `cloud_vision.py` / `cloud_ocr.py` 排除出覆盖率统计；`desensitize.py` **不在**排除名单内。

## B9. `core/config.py` 的 `Settings` 里 OSS / 对象存储 / 图像相关字段

**总结论：`Settings` 里没有任何 OSS / 对象存储 / 图像相关字段。** 逐字段列出与「通道 / 凭据 / 超时」相关者（即与图像来源可能相关的全部）：

| 字段 | 类型 / 约束 | 默认值 | 行号 | 逐字要点 |
|---|---|---|---|---|
| `provider` | `Literal["mock", "deepseek", "cloud_vision", "cloud_ocr"]` | **必填，无默认值** | `:346` | 「# ---- 模型通道 ----」 |
| `deepseek_api_key` | `str \| None` | `None` | `:347` | 唯一已声明的通道凭据字段 |
| `ai_call_timeout_s` | `float`, `gt=0` | `5.0` | `:362` | 「单次模型调用超时（秒）」；出处《高并发架构演进设计》AI 5s |
| `provider_max_retries` | `int`, `ge=0` | `5` | `:372` | 「通道调用失败后的最大重试次数（不含首次）」 |
| `circuit_error_ratio` | `float`, `gt=0, le=1` | `0.5` | `:384` | 熔断阈值 |
| `circuit_cooldown_s` | `float`, `gt=0` | `10.0` | `:396` | 半开探测间隔 |
| `internal_token` | `str`, `min_length=1` | 必填 | `:400` | 服务端间内部凭据 |
| `daily_quota_per_account` | `int`, `ge=1` | 必填 | `:401` | 成本护栏 |
| `daily_budget_total` | `int`, `ge=1` | 必填 | `:402` | 成本护栏 |
| `budget_alert_ratio` | `float`, `gt=0, lt=1` | `0.8` | `:403` | |
| `budget_degrade_ratio` | `float`, `gt=0, le=1` | `1.0` | `:404` | |
| `concurrency_limit` | `int`, `ge=1` | `4` | `:405` | CPU 池容量来源（`task_runner.py:1351`） |
| `lease_ms` | `int`, `ge=1` | `30000` | `:406` | 租约 |
| `max_retries` | `int`, `ge=0` | `3` | `:407` | **任务级**重试（与 `provider_max_retries` 语义不同，见 `:378-382`） |
| MySQL 组 | `mysql_host/user/password/database` 必填；`mysql_port=3306`；`mysql_pool_size`/`mysql_max_overflow` 必填；`mysql_readonly_host/port` 可空 | — | `:297-320` | 与图像无关 |
| Redis 组 | `redis_host` 必填；`redis_port=6379`；`redis_db=0` | — | `:341-343` | 与图像无关 |

**没有的字段**（逐项确认）：`oss_*` / `object_storage_*` / `bucket` / `endpoint` / `access_key_id` / `access_key_secret` / `sts_*` / `image_*` / `desensitize_*` / `face_*` / `plate_*` —— **`Settings` 中一个都没有**。

【关键机械约束】`model_config` 里 `extra="forbid"`（`config.py:265`），并由 `_UnknownEnvVarSource`（`config.py:224-252`）把**未被任何字段消费的 `AICORE_*` 环境变量**交给 `extra="forbid"` 判定 —— 即：**今天写一个 `AICORE_OSS_ENDPOINT=...` 会让进程启动失败**，而不是被静默忽略。`config.py:226-229` 逐字：「pydantic-settings 2.15 的 `EnvSettingsSource` 只遍历 `model_fields`…故 `os.environ` 里的未识别变量**会被静默忽略**——恰是硬规则 2 要防的「以为配了其实没配」…本类把环境变量一侧补齐」。

【凭据缺口·已登记】`config.py:109-119`：`_REAL_PROVIDERS_WITHOUT_KEY_FIELD: frozenset[str] = frozenset({"cloud_vision", "cloud_ocr"})` —— **云 OCR 通道的凭据字段当前不存在**，`config.py:111-113` 逐字：「本任务的范围是校验既有字段，新增字段等于假造接口契约（真实接入时字段名、是否必填、是否走另一套鉴权都还没定）」；生产环境会因此拒绝启动（`:524-534`），dev/test 打告警（`:601-624`）。

## B10. `provider/selector.py` 现在选择通道的输入、OCR 通道的 `provider_name` 与 `NAME`

**函数签名**（`selector.py:141-146`）：

```python
def select_providers(
    config: Settings,
    *,
    breaker: CircuitBreaker | None = None,
    clock: StepClock | None = None,
) -> Providers:
```

- **输入**：`config: Settings`（唯一位置输入）+ 两个可选注入（`breaker` / `clock`）。
- **输入里没有任何业务参数**。`selector.py:54-58` 逐字：「选择是**纯函数式**的：只读 `config`，签名里根本没有 `account_id` / `task_id` / `merchant_id` / `doc_type` / `image_key` / `request` / `headers` / `trace_id` / `idem_key` 这些名字（任务级信息属 Task 4.6 的任务处理器，不属于装配）。`tests/unit/test_provider_selector.py` 用「签名参数名集合」+ AST 标识符扫描两层把它钉住。」
- **输出**：`Providers`（`selector.py:118-130`）—— `text: TextProvider | None`、`vision: VisionProvider | None`、`ocr: OcrProvider | None`；未选中的槽位是 `None`，**MUST NOT 回落到 mock**（`selector.py:20-30`）。

**OCR 通道的 `provider_name` 与 `NAME`**：

| 通道 | `select_providers` 选它的条件 | `_ChannelEntry.provider_name` | 通道模块 `NAME` | 是否一致 |
|---|---|---|---|---|
| `cloud_ocr` | `config.provider == "cloud_ocr"` | `PROVIDER_CLOUD_OCR` = `"cloud_ocr"`（`selector.py:115`、`:319`） | `cloud_ocr.py:82`：`NAME = "cloud_ocr"` | ✅ 一致（由 `selector.py:378-382` 的 import 期断言强制） |
| `mock`（OCR 槽位） | `config.provider == "mock"` | 不走 `_REAL_PROVIDER_TABLE`；类属性 `name = MOCK_PROVIDER_NAME` = `"mock"`（`mock.py:66`、`:317`） | `MOCK_PROVIDER_NAME`（`mock.py:66`） | ✅ |

选择矩阵（`selector.py:8-13` 逐字）：

> | `config.provider` | TEXT | VISION | OCR |
> |---|---|---|---|
> | `mock` | `MockTextProvider` | `MockVisionProvider` | `MockOcrProvider` |
> | `deepseek` | `DeepSeekTextProvider` | `None` | `None` |
> | `cloud_vision` | `None` | `CloudVisionProvider` | `None` |
> | `cloud_ocr` | `None` | `None` | `CloudOcrProvider` |

**云 OCR 的合规门**：`cloud_ocr.py:92`：`COMPLIANCE_READY: bool = False`；`cloud_ocr.py:9` 注「依据 `docs/design/产品设计文档.md:1832`」；`cloud_ocr.py:131`：「**M1 不可用于真实调用**（`COMPLIANCE_READY = False`，协议 M2 前签署）。」；拒绝分支在 `cloud_ocr.py:326-329`。`selector.py:49-52` 逐字：「`cloud_vision` / `cloud_ocr` 的凭据字段**当前不存在**…它们的合规门由通道实现内部承担（`cloud_*.py` 的 `COMPLIANCE_READY = False`，Task 4.3 已交付），选择器只负责把它们选出来。」

【M1 端到端现状】`main.py:146`：`handlers={}`；`main.py:143` 注「`service/ocr_service.py` 此刻仍是空壳，注册表的 `handler_ref` 只是**字符串位置**」；`service/ocr_service.py` 全文 1 行：「`"""OCR 任务编排。第 4 组实现。"""`」。**即：`imageKey` 今天从契约进到 `require_image_key`（`api/ocr.py:156`）之后，没有任何代码把它交给任何 Provider，也没有任何代码去 OSS 取图。**

---

# C. 现有机械约束与工具

## C11. `tests/structural/test_source_guards.py`

### 被扫描的文件名清单（逐字）

该文件有**两套扫描**，范围不同：

**规则 5（外部模型 HTTP 调用只在 `provider/`）** —— 扫描范围是「`src/aicore` 下全部 `.py`，排除 `provider/` 包」：
- `test_source_guards.py:28-29`：`PROJECT_ROOT = Path(__file__).resolve().parents[2]`；`SRC = PROJECT_ROOT / "src" / "aicore"`
- `:54-55`：`def iter_python_files() -> list[Path]: return sorted(p for p in SRC.rglob("*.py") if "__pycache__" not in p.parts)`
- `:98`：`@pytest.mark.parametrize("path", iter_python_files(), ids=lambda p: str(p.relative_to(SRC)))`
- `:101-102`：`if path.parts[len(SRC.parts)] == "provider": pytest.skip("provider 包是唯一允许发起外部模型调用的层")`
- `:32`：`MODEL_CALL_LIBS = ("httpx", "requests", "aiohttp")`

**规则 6（合规红线文件不得静默降级）** —— 被扫描的**文件名清单逐字**，`:41`：

```python
GUARDED_FILES = ("service/desensitize.py", "service/verdict.py")
```

即只有**两个**文件（相对 `src/aicore`）：`src/aicore/service/desensitize.py` 与 `src/aicore/service/verdict.py`。`:340-343` 有非空下限用例 `test_guarded_files_exist_and_are_scanned` 防「文件缺失→规则静默变空」。

另：`:39`：`MIN_SCANNED_FILES = 20`（规则 5 的扫描范围非空下限，`:108-116` 断言）。

### 判「异常后继续执行」的规则边界

判定实现 `find_swallowed_exceptions`，`:73-90`（逐字）：

>     """返回「except 块内不含 raise」的行号列表（即静默降级点）。
>
>     只统计处理块自身的语句流（见 iter_handler_flow），因此：
>     - 嵌套函数 / lambda / 类里的 raise **不算**本处理块重新抛出 → 仍判违规（偏严）；
>     - 条件式重新抛出（`if strict: raise`）算已重新抛出 → 放行。
>       这是**有意接受的边界**：AST 层面无法证明 `if` 条件恒假，若连它一起判违规，
>       偏严就会变成"任何带条件的重新抛出都要写豁免"，反而促使作者删掉判断；
>       代价是「写了 raise 但条件恒不成立」这类隐性吞异常扫描不到，由人工评审兜住。
>     """

边界规则汇总：

| 边界 | 判定 | 出处 |
|---|---|---|
| 判定单元 | 每个 `ast.ExceptHandler` 独立判定 | `:85-89` |
| 违规定义 | 处理块**自身语句流**中不存在任何 `ast.Raise` | `:88` |
| 不下探的作用域 | `FunctionDef` / `AsyncFunctionDef` / `Lambda` / `ClassDef` | `:51`：`NESTED_SCOPE_NODES = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)`；`:66-68` |
| 内层 `try/except` | 内层 `ExceptHandler` 的处理块**不下探**（内层自己的 raise 不算外层重新抛出） | `:67`：`if isinstance(child, (*NESTED_SCOPE_NODES, ast.ExceptHandler)): continue` |
| 条件式重新抛出 | `if strict: raise` → **放行**（有意接受的边界） | `:78-81`、`:298-309` |
| 裸 `raise`（无参） | 算重新抛出（是 `ast.Raise` 节点） | `:88` |
| 已知漏报口 | 「写了 raise 但条件恒不成立」扫描不到，由人工评审兜住 | `:81` |
| 模块 docstring 摘要 | 「不含 raise 的 except 即判违规」 | `:7` |

### 豁免注释的正式写法与理由必填要求

`:43-47`（逐字）：

```python
# 豁免指令：`# ai-allow-swallow: <理由>`；理由必填（`\S+`），裸指令一律不豁免。
SWALLOW_EXEMPT_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"#\s*ai-allow-swallow:\s*\S+"),
    re.compile(r"#\s*noqa:\s*ai-allow-swallow:\s*\S+"),
)
```

| 项 | 内容 | 出处 |
|---|---|---|
| 正式写法 | `# ai-allow-swallow: <理由>` | `:45`、模块 docstring `:8` |
| 兼容写法 | `# noqa: ai-allow-swallow: <理由>`（**同样被接受**） | `:46`、`:10-12` |
| 理由 | **必填**（正则 `\s*\S+`）；裸指令、只有冒号后空白，一律**不豁免** | `:43`、`:9`；用例 `:312-319` |
| 应用方式 | **行级**：取 `lines[lineno - 1]`，即豁免必须在**该 `except` 那一行** | `:124-129` |
| 兼容写法的代价 | 「会让 ruff 报 `Invalid \`# noqa\` directive` 警告（退出码仍为 0），新代码请用不带 noqa 前缀的写法」 | `:10-12` |
| 端到端小样 | `test_exempted_handler_is_not_reported`（`:322-337`）证明豁免真的能放行 | `:322` |
| 取向声明 | 「规则 6 取向为「偏严 + 显式豁免」…宁可让人解释一次，也不漏掉。」 | `:7` |

### 判别力自证（该文件的显著特征）

`:166-174` `assert_boundary_is_discriminating` 要求「旧实现（`ast.walk`）漏报、新实现报违规」两条同时成立；`:148-163` 保留 `_legacy_find_swallowed` 作对照。`:274-295` 的 `test_lambda_body_cannot_hold_raise_statement` 还固化了「把 raise 写进 lambda 体是语法错误」这一事实。

## C12. `src/aicore/core/task_runner.py` 的 `run_cpu_bound`

**定义行号：`task_runner.py:1360`**（函数体至 `:1382`）。

**逐字签名**（`:1360`）：

```python
async def run_cpu_bound[U](fn: Callable[[], U], *, executor: Executor) -> U:
```

**完整 docstring 逐字**（`:1361-1379`）：

>     """把 **CPU 密集** 的同步函数放到 `executor` 执行，返回其结果。
>
>     **零参可调用**（`functools.partial` 由调用方负责）：这样签名只有一个类型参数，
>     不必引入 `ParamSpec`；本服务的 CPU 密集点（图像解码、脱敏、哈希）本来就要先绑定参数。
>
>     **`executor` 必须显式传入，MUST NOT 有默认值**：默认值会让「用了哪个池」变成隐式事实，
>     而设计文档要求两类工作**分开**——
>     「图像解码、脱敏处理、哈希与存证计算走 `run_in_executor`」（`design.md:200-206`）
>     与「MySQL 访问走线程池」（同表 L203）是**CPU 密集 vs 阻塞 I/O** 两类，
>     混在一个池里时一次图像解码会占住 MySQL 查询要用的线程。
>     强制显式传入，使「谁在用哪个池」在每一处调用点都看得见。
>
>     **重活的判定范围**（工单 §2.5b 逐字要求写进 docstring）：本函数只提供**机制**
>     （把函数放出去执行），**不判定**「什么算 CPU 密集」——那由调用方决定。
>     把判定写进本层会让「哪些工作该下池」散进 `core`，而调用方才是知道
>     「这次解码多大、这次哈希多长」的那一层。
>
>     **实现用 `loop.run_in_executor`**：它与 `design.md:204` 逐字要求的 `run_in_executor`
>     是同一件设施，故「文档要求的东西在代码的哪里」不需要额外解释。
>     """

**函数体逐字**（`:1381-1382`）：

```python
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(executor, partial(_invoke, fn))
```

**逐条回答**：

| 问题 | 结论 | 出处 |
|---|---|---|
| 默认线程池由谁创建 | **`run_cpu_bound` 不创建任何池**。池由调用方提供：`cpu_pool(max_workers)`（`:1343-1357`）或 `TaskRunner` 自建（`:499-540`，`executor=None` 时 `cpu_pool(config.concurrency_limit)`） | `:1360`（无默认值）；`:538-540`；`:1343` |
| 默认线程池由谁释放 | **不是 `run_cpu_bound`**。`TaskRunner` 只关**自建**的池：`stop()`/`aclose()` → `self._owned_executor` 为真时 `self._executor.shutdown(wait=False)`；注入的池不被关闭（「谁创建谁释放」） | `:1002-1017`（`stop` 的 docstring `:1003`：「关停：释放自建的 CPU 池（`shutdown(wait=False)`）；**幂等**」）；`:538`（`self._owned_executor = executor is None`） |
| 入参怎么传 | `fn` 是**零参可调用**，参数绑定（`functools.partial`）由**调用方**负责 | `:1363-1364` |
| 能不能传 kwargs | **不能**。签名里没有 `**kwargs`，`fn` 必须是 `Callable[[], U]` | `:1360`、`:1363` |
| 返回值是什么 | 返回 `fn()` 的结果 `U`（直接 `return await loop.run_in_executor(...)`，无包装、无转换） | `:1382` |
| 异常怎么冒泡 | **不做任何捕获**：函数体中无 `try` / `except`；`fn` 抛出的异常经 future 原样传播给 awaiter | `:1381-1382`（全文即此两行） |
| 有没有默认超时 | **没有**。签名无 `timeout_s`，函数体不调用 `asyncio.wait_for` / `future.result(timeout=...)` | `:1360`、`:1381-1382` |
| `Executor` 从哪来 | `task_runner.py:164`：`from concurrent.futures import Executor, ThreadPoolExecutor` | `:164` |
| 显式传 `None` 会怎样 | 是**合法**的 Python 语义（= 事件循环默认执行器），且有用例钉住该退化路径 | `test_cpu_pool.py:138-161`（`executor=None` 真实传入） |
| 包装层 `_invoke` | `partial(_invoke, fn)` 单包一层，使「交给执行器的东西一定是零参可调用」在类型上成立 | `:1385-1394` |
| `cpu_pool` 线程名前缀 | `cpu_pool(max_workers, thread_name_prefix=CPU_THREAD_PREFIX)`，使「这次图像解码跑在哪个池里」可判定 | `:1343-1357`（docstring `:1346-1349`） |
| 当前调用点 | **`src/` 下零调用点**（仅定义与文档）；`tests/` 有用例 | `tasks.md:48` 逐字：「`run_cpu_bound`（`src/aicore/core/task_runner.py`）在 `src/` 下**零调用点**（唯一出现处是它自己的定义与文档）」 |

## C13. `tests/unit/test_cpu_pool.py` 已钉住的行为

| 用例名 | 行号 | 断言要点 |
|---|---|---|
| `test_cpu_bound_work_runs_outside_the_event_loop_thread` | `:67` | ① 工作线程 `threading.get_ident() != 事件循环线程 ident`；② 线程名 `startswith(CPU_THREAD_PREFIX)`（「属于哪个池」的唯一可判定证据）；③ `order == ["cpu"]`（fn 确实被执行） |
| `test_event_loop_keeps_running_while_cpu_work_is_in_flight` | `:91` | CPU 函数 `time.sleep(0.1)` + 定时协程 `asyncio.sleep(0.01)`；断言**完成顺序** `order == ["timer", "cpu"]`（取顺序而非耗时）；`asyncio.wait_for(..., timeout=5)` 两道。docstring 自认「靠 10× 余量」（`:103-111`），极端抢占下可能假红 |
| `test_default_executor_path_still_runs_off_the_event_loop_thread` | `:138` | **真的**传 `executor=None`；断言 `ident != loop_thread`、`order == ["cpu"]`、`name` 非空串。边界如实登记：「默认池是进程共享的，故「属于哪个池」在这里无从断言」（`:145-146`） |
| `test_criteria_discriminate_against_a_direct_call` | `:167` | **判别力自证**：用直调变异体，断言 `ident == loop_thread`、`not name.startswith(CPU_THREAD_PREFIX)`、`order == ["cpu", "timer"]` —— 即第 22/23 条在变异体上必红 |
| `test_runner_builds_a_dedicated_pool_sized_by_concurrency_limit` | `:270` | `executor=None` 时自建：`isinstance(runner.executor, ThreadPoolExecutor)`、`runner.executor._max_workers == 3`（= `concurrency_limit`）、线程名带前缀；MUST NOT 落到默认执行器 |
| `test_runner_shuts_down_only_the_pool_it_created` | `:288` | 自建池：`stop()` + `aclose()`（幂等）后 `submit` 抛 `RuntimeError`；注入池：`stop()` 后 `submit(lambda: 42).result(timeout=5) == 42`（未被关闭） |
| `test_cpu_pool_threads_carry_the_documented_prefix` | `:320` | `cpu_pool(max_workers=1).submit(...)` 的线程名 `startswith(CPU_THREAD_PREFIX)` |
| `test_run_cpu_bound_requires_an_explicit_executor` | `:330` | **签名级**：`inspect.signature` → `executor_param.kind is KEYWORD_ONLY` 且 `executor_param.default is Parameter.empty`（无默认值） |
| `test_runner_module_has_no_blocking_sleep_calls` | `:345` | AST 扫描 `task_runner.py`：不存在 `time.sleep` / `time.join`（`node.func.value.id == "time"` 且 `attr in {"sleep","join"}`） |

【文件级约束】`:21`：「睡眠豁免：3 处（机械判据逐文件比对，见 `tests/structural/test_sleep_exemption_counts.py`）」；`sleep` 豁免注释写法为 `# ai-allow-sleep: <理由>`（`:12`、`:61`、`:122`、`:182`）。

## C14. 日志字段白名单 / 「不得记敏感信息」约定，与 11.2 的判据现状

### `src/aicore/core/logging.py`

| 机制 | 内容 | 行号 |
|---|---|---|
| **必含字段（schema 白名单）** | `REQUIRED_LOG_FIELDS`，**12 个**：`time` / `level` / `app` / `service` / `module` / `traceId` / `spanId` / `uid` / `bizType` / `opCode` / `code` / `message`。逐字注释：「PDD §8.5.1 L1747 的必含字段，**逐字**。供用例与后续任务比对，MUST NOT 改名。」 | `:124-140` |
| 输出字段顺序 | `_FIELD_ORDER`：必含字段在前，附加字段（`traceIdSource` / `exception` 等）在后 | `:142-158` |
| **MUST NOT 记录的内容** | 「**明文密钥、支付敏感信息、原始图像（含 base64 与图像内容）、未脱敏证件字段**一律不得进入日志。业务代码只传结构化字段，MUST NOT 手工拼字符串——拼进字符串里的东西本模块识别不出来。」（标注出处「PDD §8.5.1 L1748」） | `:47-50` |
| 兜底 1：`uid` 强制脱敏 | `desensitize_uid()`：保留首 3 末 4，其余打码；由处理器对每条记录强制执行 | `:54-55`、`:119-122`、`:194-201` |
| 兜底 2：密钥类字段名打码 | `_SENSITIVE_FIELD_NAMES`（精确名：`password`/`passwd`/`pwd`/`secret`/`token`/`api_key`/`apikey`/`authorization`/`credential`/`credentials`/`private_key`/`access_token`/`refresh_token`/`id_token`）+ `_SENSITIVE_FIELD_SUFFIXES`（后缀：`_password`/`_passwd`/`_secret`/`_token`/`_api_key`/`_credential`/`_credentials`）→ 取值替换为 `***` | `:160-191` |
| 明确的边界 | 「**只认字段名、不扫取值内容**——按内容识别实体属于脱敏组件（正则 + 实体识别）的职责，在这里重复实现只会造出第二套会漂移的口径。」 | `:58-59` |
| 不做子串匹配的理由 | 「`token_count` / `total_tokens` / `max_tokens` 是 LLM 成本护栏的核心数据，抹掉它们等于把可观测性一起抹掉。」 | `:181-182` |
| 调用纪律 | 「MUST NOT 用它手工拼字符串：只传结构化字段（`bizType` / `opCode` / `code` / `uid` …），拼接会把密钥、原始图像之类的东西绕过本模块的脱敏与打码。」 | `:495-496` |

**注意**：`REQUIRED_LOG_FIELDS` 是**必含**字段清单，**不是**「只允许这些字段」的白名单——调用方可传任意结构化字段（用例 `test_caller_structured_fields_round_trip`，`test_logging.py:301`）。

### `src/aicore/core/trace.py`

**没有任何**日志字段白名单或敏感信息约定。全文与「字段」有关的仅两处：`trace.py:9`（头缺失时自行生成 16 位小写 hex，并在日志字段 `traceIdSource` 中标记）、`trace.py:29`（`#: 日志标记字段名：区分「网关注入」与「本服务自行生成」。`）。脱敏/敏感信息约定**不在这里**，在 `logging.py`。

### `tests/unit/test_logging.py` 有没有「敏感字段不进日志」的用例？

**有，但只覆盖两类，且都不是「原始图像」。**

| 用例 | 行号 | 断言要点 | 是否覆盖 11.2 的判据 |
|---|---|---|---|
| `test_raw_certificate_like_value_never_reaches_the_output` | `:632` | 构造形似 18 位居民身份证号的哨兵 `CERT_NUMBER_SENTINEL`（`:85`：「形状像 18 位居民身份证号的**测试哨兵**（非真实证件号，校验位无意义）」），经 `uid=` 传入后断言 **整段输出** 不含该哨兵（`:649`），且 `record["uid"] == CERT_NUMBER_MASKED`（`:651`） | **是**。tasks.md `:122` 的判据逐字「构造含证件号的输入，断言日志中不出现明文」**已存在等价实现** |
| `test_desensitize_uid_keeps_only_head_and_tail` | `:664` | 参数化：保留首 3 末 4，中间打码；`raw not in desensitize_uid(raw)` | 辅助 |
| `test_desensitize_uid_never_leaks_length_zero_input` | `:671` | 太短整串打码 | 辅助 |
| `test_secret_named_fields_are_redacted` | `:677` | 密钥类**字段名**取值一律打码 | 覆盖「明文密钥」的一半 |
| `test_non_secret_fields_are_not_redacted` | `:701` | 非密钥字段不误伤（含 `token_count` 类） | 反向边界 |
| `test_raw_validation_error_carries_the_password_in_its_untruncated_input` | `:1098` | 证明原始 `ValidationError` 的 input **确实带口令**（用于反证必须只用 loc/msg） | 辅助 |

**11.2 判据现状结论**：
- 「**未脱敏证件字段**不进日志」的判据**已存在**（`test_logging.py:632`，通过 `uid` 通道）。
- 11.2 要求里的另一半「**确保日志不含原始图像**」**没有用例**：`test_logging.py` 全文无任何以图像/字节/base64 为输入的用例（grep `原始图像` 在该文件零命中；`logging.py:49` 只有文字规定）。
- 且 `tasks.md:122` 的 11.2 条目本身仍**未勾选**（`- [ ] 11.2 实现日志脱敏保障（**确保日志不含原始图像与未脱敏证件字段**）；验证：敏感信息泄露扫描用例通过（构造含证件号的输入，断言日志中不出现明文）`），即「原始图像」这一半**留到第 11 组**。

---

# 未规定 / 冲突 清单

## 一、文档未规定（MUST NOT 猜测补全）

| # | 未规定项 | 已在文档中出现的最近表述 | 缺口 |
|---|---|---|---|
| N1 | 脱敏的**检测器选型**（用什么做人脸/车牌检测：自研、云 API、开源模型） | `design.md:62`「人脸 / 车牌检测后区域覆盖或不可逆处理」 | 只规定动作，无选型 |
| N2 | 脱敏的**算法 / 阈值 / 精度门槛** | `design.md:305` 把漏检列为**已接受风险**，兜底手段是抽样人工复核 | 无任何数字门槛 |
| N3 | 脱敏的**第三方库** | `pyproject.toml:28` 存在 `pillow>=12.3` | 无权威文档指定任何库为脱敏载体 |
| N4 | **脱敏超时值** | `tasks.md:61`「脱敏超时拒绝用例」 | 无文档数字、`Settings` 无字段（`ai_call_timeout_s` 的 docstring 自限为「单次模型调用超时」） |
| N5 | 「脱敏**失败**」的**判定形态**（异常类型 / 错误码） | `design.md:62`、`tasks.md:62` 只给**终态**（`FAILED` + `error_code='4003'`） | 失败如何被识别（返回值？异常？空产物？）未规定 |
| N6 | **服务端如何从 `imageKey` 取到图像字节** | `er.md:159`「原始图像前端直传，服务端脱敏后送视觉模型」 | 无 OSS 客户端依赖、无 OSS 配置字段、无鉴权方式规定 |
| N7 | **脱敏后对象存哪**（bucket / 前缀 / 生命周期 / 谁写） | `er.md:302`「原图 180 天 / 脱敏缩略图 30 天」 | 归属与路径未规定；`Settings` 无对象存储字段 |
| N8 | **脱敏后的对象键如何回传/替换**给 Provider | `design.md:62`「产出脱敏后对象」 | 新键如何生成、原键是否保留，未规定 |
| N9 | 「**降级**」的定义 | `spec.md:86`「脱敏 MUST NOT 被跳过或降级」 | 无判据 |
| N10 | 「**不可逆处理**」的定义 | `design.md:62`、`tasks.md:61` | 无定义（是否等于区域覆盖+重编码？是否禁止可还原的模糊？） |
| N11 | 人脸/车牌**检测的输入规模**（单图、多图、视频帧） | `openapi.yaml` 只有单个 `imageKey`（`:706`） | OCR 场景单图；但 M2 的 `imageKeys`（`:924`）是否共用同一脱敏阶段，未规定 |
| N12 | **加密**要求（README 提到但 D4/5.1 无落地条目） | `README.md:24`「图像脱敏 / 加密 / 审计」；PDD `:1623`「图像脱敏（去无关人脸/车牌）+ 加密 + 审计」 | `design.md` D4 与 `tasks.md:61` 均**只**规定脱敏，未规定加密的落点与算法 |
| N13 | 脱敏的**并发/批处理口径**（是否可对同一图多次调用） | `design.md:200-206` 只说走线程池 | 幂等性/缓存未规定 |

## 二、文档之间不一致

| # | 冲突 | 双方原文 | 性质与当前可依赖的裁定 |
|---|---|---|---|
| C-1 | **脱敏超时的错误码** | 甲方：`design.md:62`「若脱敏失败或超时，任务直接转人工复核（`4003` / `MANUAL_REVIEW`）」；`tasks.md:61`「脱敏失败或超时即拒绝外发…+ `4003`」。乙方：`spec.md:72`「依赖调用超时 MUST 与通道失败区分标识，返回 `5002`」；`spec.md:227`「后者返回 `5002`」；`tasks.md:41`「**超时 / 熔断终码 = `5002`**；`4003` 只留给「等到了失败」」 | **未裁定**。`tasks.md:62` 的口径更正**只**把 `MANUAL_REVIEW` 改成 `FAILED`，**未处理超时码**。而脱敏是**本地 CPU 计算、非外部依赖调用**，`5002` 是否适用文档未说 |
| C-2 | **脱敏失败/超时的任务终态** | 甲方（原句）：`tasks.md:61`「任务转 `MANUAL_REVIEW` + `4003`」；`design.md:62`「（`4003` / `MANUAL_REVIEW`）」。乙方（口径更正）：`tasks.md:62`「M1 的失败终态**只有 `FAILED`**…**MUST NOT** 写 `MANUAL_REVIEW`」 | **已裁定，以裁定 (a) 为准**（`tasks.md:62` 自身声明「以裁定 (a) 为准」）。注意事项：`design.md:62`（决策原文）**未同步更正**，仍写 `MANUAL_REVIEW`——读 design.md 会得到与 tasks.md 相反的口径 |
| C-3 | **「区域覆盖」是否被允许** | 甲方：`design.md:62`「人脸 / 车牌检测后区域覆盖**或**不可逆处理」（两种都允许）。乙方：`tasks.md:61`「人脸 / 车牌检测后**不可逆处理**」（只留一种） | **未裁定**。措辞宽严不一；tasks 侧更严 |
| C-4 | **脱敏算法自述的进度** | 甲方：`service/desensitize.py:8`「**第 4 组实现具体算法**；本任务仅建文件以保证结构检查从第一天起生效。」乙方：`tasks.md:48`「`run_cpu_bound`…在 `src/` 下**零调用点**…CPU 密集链路（图像解码 / 脱敏 / 哈希存证）**本阶段根本没接上**」 | **代码现状与自述不符**。`desensitize.py` 至今 9 行空壳，无算法；docstring 的「第 4 组实现」未发生 |
| C-5 | **脱敏在 PDD 的覆盖范围** | 甲方：PDD `:1104-1108` 与 `:1623` 把脱敏放在 **K1 视觉审核（M2）** 与 §7.9 通则。乙方：PDD `§5.12.1.2 证照 OCR（K-01）`（`:1090-1100`）**通篇未提脱敏**；而 `openapi.yaml:50` 明写 OCR 也脱敏 | **M1 的 K-01 脱敏要求，其权威来源是 `spec.md:86` + `design.md` D4 + `openapi.yaml:50`，不是 PDD 的 K-01 条目**。PDD 只在 K1/通则层覆盖 |
| C-6 | **脱敏对象存储在 AICORE 之外还是之内** | 甲方：`er.md:141`「原始图像不落 AICORE」、`:159`「OSS（仅存对象键）」。乙方：`er.md:302`「原图 180 天 / 脱敏缩略图 30 天」（留存周期像是 AICORE 的责任） | **归属未裁定**。`Settings` 无对象存储字段 ⇒ AICORE 当前无写入 OSS 的能力载体 |
| C-7 | （轻）**README 与 design 的架构口径** | 甲方：`README.md:75`「**性能 / 成本**：全部异步任务化（**MQ + 进度回调**）；Redis 令牌桶按账号限流」 | 乙方：`design.md:42`（D2 标题）「异步任务用「MySQL 任务表为事实源 + Redis 原子领取」的多实例安全队列，**不引入 RabbitMQ**」；`design.md:46` 逐字「③ 不新增中间件就少一个高可用组件」 | 已知偏差（README §4.2 的措辞沿用了旧口径），**与脱敏无直接关系**，但 README §4.2 被本服务公文引为「功能与质量基线」（`README.md:3-4`）。注：`README.md:88` **未**就此作任何更正说明 |

---

## 附：本次取证的命令边界

- 全程只读：未运行任何写入、未连接 MySQL/Redis/网络、未派发子 agent。
- 唯一新增文件：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/recon-2-image-desensitize.md`。
- 未修改任何代码或文档。
