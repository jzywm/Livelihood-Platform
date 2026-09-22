# recon-1 契约 ↔ 数据映射取证（第 5 组 证照 OCR K-01）

> **取证范围**：`D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`，HEAD `2a9d6dd`。
> **取证性质**：只读。本文件是本次唯一被写入的文件，未修改任何代码/文档，未运行写库或联网命令，未派发子 agent。
> **引用约定**：下文 `文件:行号` 的行号以 HEAD `2a9d6dd` 为准；引号内为**逐字**原文（含原文的半角/全角标点差异）。
> **来源分类**：`【权威文档】`= openapi.yaml / er.md / DDL / openspec 变更文档；`【代码现状】`= `src/`、`tests/` 下的实际代码与注释；`【冲突】`= 文档之间或文档与代码之间的不一致，集中在末尾 §D。

---

## A. 契约侧（`services/aicore/docs/openapi.yaml`）

### A1. `OcrField` 的逐字段形状（openapi.yaml:714-732）

```yaml
714:     OcrField:
715:       type: object
716:       required: [fieldName, value, confidence]
717:       properties:
718:         fieldName:
719:           type: string
720:           description: 字段名（统一社会信用代码/名称/法定代表人/有效期至/经营范围等）
721:           example: 统一社会信用代码
722:         value:
723:           type: string
724:           description: 识别值（脱敏输出）
725:           example: 911301********1234
726:         confidence:
727:           type: number
728:           format: float
729:           minimum: 0
730:           maximum: 1
731:           description: 单字段识别置信度
732:           example: 0.98
```

| 字段名 | 类型 | 必填 | example | description 逐字原文 | 出处 |
|---|---|---|---|---|---|
| `fieldName` | `string` | 是（`required: [fieldName, value, confidence]`） | `统一社会信用代码` | `字段名（统一社会信用代码/名称/法定代表人/有效期至/经营范围等）` | openapi.yaml:716、718-721 |
| `value` | `string` | 是 | `911301********1234` | `识别值（脱敏输出）` | openapi.yaml:716、722-725 |
| `confidence` | `number` / `format: float` / `minimum: 0` / `maximum: 1` | 是 | `0.98` | `单字段识别置信度` | openapi.yaml:716、726-732 |

- 无 `nullable: true`、无 `additionalProperties` 约束（openapi.yaml:714-732 全文如上）。
- 【冲突】契约把 `confidence` 列为**必填**；【代码现状】`src/aicore/provider/results.py:70-72` 把它做成可空并允许缺失：`fieldName: FieldName` / `value: str`（L71）/ `confidence: float | None = None`（L72），并在 L66-68 写明 `confidence` 可空：`通道未给出该字段置信度时保持 None，MUST NOT 补 0`。`cloud_ocr.py:271-272` 同口径：`fieldName 与 value 必填，confidence 缺失补 None（MUST NOT 补 0）`。

### A2. `MatchResult` 的逐字段形状（openapi.yaml:733-754）

```yaml
733:     MatchResult:
734:       type: object
735:       required: [validity, categoryMatch, summary]
736:       properties:
737:         validity:
738:           type: string
739:           description: 有效期比对结果（对含有效期字段的证照）
740:           enum: [VALID, EXPIRING, EXPIRED, UNKNOWN]
741:           example: VALID
742:         categoryMatch:
743:           type: boolean
744:           description: 经营范围/类目比对是否匹配
745:           example: true
746:         summary:
747:           type: string
748:           description: 一句话核验结论（面向人工核验）
749:           example: 证照在有效期内，经营范围与申报类目一致
750:         suggestions:
751:           type: array
752:           description: 人工核验提示（如「有效期不足 90 天」「类目不符，请人工核对」）
753:           items:
754:             type: string
```

| 字段名 | 类型 | 必填 | example | description 逐字原文 | 出处 |
|---|---|---|---|---|---|
| `validity` | `string`，`enum: [VALID, EXPIRING, EXPIRED, UNKNOWN]` | 是 | `VALID` | `有效期比对结果（对含有效期字段的证照）` | openapi.yaml:735、737-741 |
| `categoryMatch` | `boolean` | 是 | `true` | `经营范围/类目比对是否匹配` | openapi.yaml:735、742-745 |
| `summary` | `string` | 是 | `证照在有效期内，经营范围与申报类目一致` | `一句话核验结论（面向人工核验）` | openapi.yaml:735、746-749 |
| `suggestions` | `array`，`items: string` | **否**（不在 `required` 列表内） | 无 example | `人工核验提示（如「有效期不足 90 天」「类目不符，请人工核对」）` | openapi.yaml:735、750-754 |

**`validity` 的取值域**：`VALID` / `EXPIRING` / `EXPIRED` / `UNKNOWN`，出处 openapi.yaml:740（契约侧唯一权威定义）。

**「临期」（`EXPIRING`）的判定阈值**：**文档未规定**。

- 契约里 `EXPIRING` 只出现在 openapi.yaml:740 的 `enum` 行，全文再无天数/日期阈值（openapi.yaml 全文 1656 行，`EXPIRING` 仅 1 处命中）。
- `er.md:341` 的 `validity` 只写 `有效期比对结果`（无阈值）；`er.md:36`（ER 图注释）只写 `VALID/EXPIRING/EXPIRED/UNKNOWN`。
- 与 `EXPIRING` 相关的**唯一数字**是 openapi.yaml:752 / er.md:344 / `deploy/sql/ddl/11_ocr_result.template.sql:34` 的 `suggestions` **示例文案**「有效期不足 90 天」——它是 `suggestions` 的 example/注释，**不是** `EXPIRING` 的判定规则（三处都没写「剩余有效期 < 90 天 ⇒ EXPIRING」）。
- 【权威文档】第 5 组工单只要求「临期」用例、未给阈值：`openspec/changes/implement-aicore-service/tasks.md:65` 逐字 `实现有效期与经营类目比对（validity ∈ VALID / EXPIRING / EXPIRED / UNKNOWN，categoryMatch、一句话结论 summary 与人工核验提示 suggestions）；验证：有效期内 / 临期 / 已过期 / 无有效期字段 / 类目不符五类用例通过`。
- 跨服务可参考但**不属于 AICORE 侧规定**的口径（列于 §D 供对照）：`docs/待评审事项汇总.md:28` `B-06 证照临期提前 30 天★`、同文件:165 `B-06 | CRED | 证照临期扫描窗口(EXPIRING) | 提前 N 天未定`、`services/cred/docs/er.md:262` `证照临期扫描窗口（EXPIRING 阈值） | 提前 N 天（openapi CertStatus 未含天数） | 评审 + 运行标定`、`docs/design/产品设计文档.md:1000` `资质临期 | 证照有效期 ≤30 天`（A4 预警口径）。
- 【代码现状】AICORE 侧无任何阈值实现：`src/aicore/service/ocr_match.py` 全文仅 1 行（`"""有效期与经营类目比对（纯函数）。第 4 组实现。"""`），无函数、无常量。

### A3. `OcrResult` 的必填集与嵌套关系（openapi.yaml:755-769）

```yaml
755:     OcrResult:
756:       type: object
757:       required: [fields, matchResult]
758:       properties:
759:         fields:
760:           type: array
761:           description: 结构化提取字段
762:           items:
763:             $ref: '#/components/schemas/OcrField'
764:         matchResult:
765:           $ref: '#/components/schemas/MatchResult'
766:         needsManualReview:
767:           type: boolean
768:           description: 识别置信度不足，需转人工核验兜底
769:           example: false
```

- **必填集**：`required: [fields, matchResult]`（openapi.yaml:757）。`needsManualReview` **不在必填列表内**（L766-769）。
- **嵌套关系**：`OcrResult.fields` → `array<OcrField>`（L759-763）；`OcrResult.matchResult` → `MatchResult`（L764-765）；`MatchResult` 内部为 4 个标量/数组字段（A2 表），**不再嵌套对象**。
- `OcrResult` 内**没有** `taskId` 字段（L755-769 全文如上）；任务号在 `TaskResult` 顶层（openapi.yaml:802-807）。

### A4. `TaskResult.result` 的多态口径逐字原文（openapi.yaml:798-839）

```yaml
798:     TaskResult:
799:       type: object
800:       required: [taskId, type, status, createdAt]
...
819:         result:
820:           description: 任务结果，按 type 区分；PROCESSING 时为空，FAILED 时为空
821:           oneOf:
822:             - $ref: '#/components/schemas/OcrResult'
823:             - $ref: '#/components/schemas/VisionReviewResult'
824:             - $ref: '#/components/schemas/KitchenAnomalyResult'
825:             - $ref: '#/components/schemas/RiskPredictResult'
826:         errorCode:
827:           type: string
828:           description: FAILED 时的业务码（如 4003 通道失败已转人工 / 5002 依赖超时）
829:           example: '4003'
```

- `oneOf` 四支逐字：`OcrResult`（L822）、`VisionReviewResult`（L823）、`KitchenAnomalyResult`（L824）、`RiskPredictResult`（L825）。
- 「PROCESSING 时为空 / FAILED 时为空」**原句**（L820）：`任务结果，按 type 区分；PROCESSING 时为空，FAILED 时为空`。
- 接口级同口径原句（openapi.yaml:114-115）：`status=PROCESSING 时 result 为空；SUCCEEDED 时 result 按 type 返回对应结构；FAILED 时返回 errorCode（4003 通道失败已转人工队列 / 5002 依赖超时等）。`
- 「任务结果 = OcrResult」原句（openapi.yaml:52）：`异步任务化：受理即返回 taskId，前端轮询 GET /aicore/tasks/{taskId} 取结果（任务结果 = OcrResult）。`
- 另：`result` **不在** `TaskResult.required` 内（L800 `required: [taskId, type, status, createdAt]`）。

### A5. 「经营类目比对」（`categoryMatch`）的判定规则

**契约与文档均未规定「拿哪个字段和什么比」**。逐处证据：

| 来源 | 出处 | 逐字原文 | 是否给出判定规则 |
|---|---|---|---|
| 契约 | openapi.yaml:742-745 | `categoryMatch:` / `type: boolean` / `description: 经营范围/类目比对是否匹配` / `example: true` | 否（只有一句布尔语义） |
| 契约（OCR 入参） | openapi.yaml:702-713 | `OcrRequest` 的 `required: [imageKey, docType]`，属性仅 `imageKey`/`docType`/`scene` | 否（**入参里没有「申报类目」字段**） |
| er.md §6.2 | er.md:342 | `经营范围/类目比对是否匹配` | 否 |
| er.md §7.2 | er.md:478 | `证照自动提取字段、比对有效期/类目（K-01），减少 A-01 人工核验量，仅预审、人工核验兜底。` | 否 |
| DDL 注释 | deploy/sql/ddl/11_ocr_result.template.sql:32 | `COMMENT '经营范围/类目比对是否匹配'` | 否 |
| PDD §5.12.1.2 | docs/design/产品设计文档.md:1092、1096、1098 | `证照上传后自动提取字段、比对有效期/类目，减少人工核验量。` / `系统 OCR 提取字段并比对有效期/类目;` / `系统返回核验结果（fields、matchResult）。` | 否 |
| PDD 接口表 | docs/design/产品设计文档.md:1604 | `POST /api/v1/aicore/ocr | 证照 OCR 核验（K2,提取字段+比对有效期/类目） | {image, docType} | {fields[], matchResult} | 4003` | 否 |
| openspec 工单 | openspec/changes/implement-aicore-service/tasks.md:65 | `实现有效期与经营类目比对（… categoryMatch、一句话结论 summary 与人工核验提示 suggestions）` | 否（只列字段，未给规则） |
| openspec 需求 | openspec/.../specs/ai-core-service/spec.md:44、49 | `比对有效期与经营类目` / `系统返回结构化字段（含单字段置信度）与有效期 / 类目比对结论` | 否 |
| 代码 | src/aicore/service/ocr_match.py:1（全文 1 行） | `"""有效期与经营类目比对（纯函数）。第 4 组实现。"""` | 代码里没有 |
| 代码（Mock 通道） | src/aicore/provider/mock.py:283-286 | 仅生成 `经营范围`/`许可范围` 的**值文本**（`f"{first}；{second}（依法须经批准的项目除外）"`），不产出 `categoryMatch` | 代码里没有 |
| 代码（结果装配） | src/aicore/service/ocr_service.py:1（全文 1 行） | `"""OCR 任务编排。第 4 组实现。"""` | 代码里没有 |

**结论**：`categoryMatch` 的判定规则 = **未规定**；且契约的 OCR 入参（`imageKey`/`docType`/`scene`）中**没有任何「申报类目/经营范围」入参**，故「与什么比」在契约侧亦无落点（此事实仅陈述，不构成建议）。

### A6. `summary` / `suggestions` 的生成要求

**「模型产出还是规则产出」= 文档未规定**。逐处证据：

| 来源 | 出处 | 逐字原文 | 是否规定生成主体 |
|---|---|---|---|
| 契约 | openapi.yaml:746-749 | `summary:` / `type: string` / `description: 一句话核验结论（面向人工核验）` / `example: 证照在有效期内，经营范围与申报类目一致` | 否 |
| 契约 | openapi.yaml:750-754 | `suggestions:` / `type: array` / `description: 人工核验提示（如「有效期不足 90 天」「类目不符，请人工核对」）` / `items: type: string` | 否 |
| er.md §6.2 | er.md:343 | `一句话核验结论（面向人工核验）` | 否 |
| er.md §6.2 | er.md:344 | `人工核验提示（如「有效期不足 90 天」）` | 否 |
| DDL 注释 | deploy/sql/ddl/11_ocr_result.template.sql:33、34 | `COMMENT '一句话核验结论（面向人工核验）'` / `COMMENT '人工核验提示（如「有效期不足 90 天」）'` | 否 |
| PDD | docs/design/产品设计文档.md:1098 | `系统返回核验结果（fields、matchResult）。` | 否（连 summary/suggestions 二字都未出现：PDD 全文无 `summary`/`suggestions` 命中） |
| openspec 工单 | openspec/changes/implement-aicore-service/tasks.md:65 | `… 一句话结论 summary 与人工核验提示 suggestions）` | 否 |
| openspec 需求 | openspec/.../specs/ai-core-service/spec.md:44、49 | `OCR 结果 MUST 可追溯至其任务与判定依据。` / `… 与有效期 / 类目比对结论，并标注是否需要人工核验` | 否 |
| 代码 | src/aicore/service/ocr_match.py:1、src/aicore/service/ocr_service.py:1 | 均为 1 行占位 docstring | 代码里没有 |
| 代码（相邻事实） | src/aicore/provider/mock.py:249-253、442 | 文本通道的句式模板 `已按确定性规则处理该请求，结论见 payload 字段数 {n}。`，被用于 `ProviderResult.text`（L442） | 与 `MatchResult.summary` **无装配关系**（无任何代码把 `text` 写入 `summary`） |

**结论**：`summary` / `suggestions` 的生成要求（模型产出 / 规则产出 / 由谁拼装）= **未规定**；两字段在 `ocr_result` 中分别落在 `summary varchar(255) NOT NULL` 与 `suggestions_json JSON NULL`（见 B7）。

---

## B. 表侧（三源交叉）

### B7. `ocr_result` 三源逐列比对

三源：`er.md` §6.2（er.md:335-345，含 §7.2 er.md:476-484）、`deploy/sql/ddl/11_ocr_result.template.sql:28-37`、`src/aicore/repository/models.py:161-195`。

**三源列清单（逐字）**

```sql
-- deploy/sql/ddl/11_ocr_result.template.sql:28-37
28: CREATE TABLE IF NOT EXISTS `{table}` (
29:     `task_id`             varchar(32)  NOT NULL             COMMENT '= ai_task.task_id，1:1 同月分片',
30:     `fields_json`         json         NOT NULL             COMMENT '结构化提取字段；OcrField = {fieldName, value（脱敏）, confidence（0~1）}',
31:     `validity`            enum('VALID','EXPIRING','EXPIRED','UNKNOWN') NOT NULL COMMENT '有效期比对结果',
32:     `category_match`      tinyint(1)   NOT NULL DEFAULT 0   COMMENT '经营范围/类目比对是否匹配',
33:     `summary`             varchar(255) NOT NULL             COMMENT '一句话核验结论（面向人工核验）',
34:     `suggestions_json`    json         NULL     DEFAULT NULL COMMENT '人工核验提示（如「有效期不足 90 天」）',
35:     `needs_manual_review` tinyint(1)   NOT NULL DEFAULT 0   COMMENT '识别置信度不足 -> 转人工核验兜底（C8）',
36:     PRIMARY KEY (`task_id`)
37: ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='证照 OCR 结果（K-01），随任务同月分表 ocr_result_YYYYMM';
```

```python
# src/aicore/repository/models.py:161-195（逐列）
161: class OcrResult(Base):
164:     __tablename__ = "ocr_result"
166:     task_id: Mapped[str] = mapped_column(String(32), primary_key=True)
167:     fields_json: Mapped[list[Any]] = mapped_column(JSON(), nullable=False)
168:     validity: Mapped[str] = mapped_column(Enum("VALID","EXPIRING","EXPIRED","UNKNOWN", name="ocr_result_validity", native_enum=True, validate_strings=True, length=8), nullable=False)
181:     category_match: Mapped[bool] = mapped_column(Boolean(), nullable=False, server_default=text("0"))
186:     summary: Mapped[str] = mapped_column(String(255), nullable=False)
187:     suggestions_json: Mapped[list[Any] | None] = mapped_column(JSON(), nullable=True)
188:     needs_manual_review: Mapped[bool] = mapped_column(Boolean(), nullable=False, server_default=text("0"))
194:     # DDL 里本表只有 PRIMARY KEY(task_id)，无其他索引与外键（同月分片的一致性靠路由保证）。
195:     __table_args__ = ()
```

| 列名 | er.md §6.2（类型 / 空 / 键 / 默认 / 说明行号） | DDL（类型 / 可空 / 默认 / 行号） | models.py（类型 / 可空 / 默认 / 行号） | 三源一致？ |
|---|---|---|---|---|
| `task_id` | `varchar(32)` / `NO` / `PK` / `—` / 说明 `= ai_task.task_id，1:1 同月分片`（er.md:339） | `varchar(32)` / `NOT NULL` / 无默认 / `PRIMARY KEY (task_id)`（DDL:29、36） | `String(32)` / 非空（`primary_key=True`）/ 无默认（models.py:166） | ✅ 一致 |
| `fields_json` | `JSON` / `NO` / `—` / `—` / 说明 `结构化提取字段；OcrField = {fieldName, value(脱敏), confidence(0~1)}`（er.md:340） | `json` / `NOT NULL` / 无默认 / COMMENT `结构化提取字段；OcrField = {fieldName, value（脱敏）, confidence（0~1）}`（DDL:30） | `JSON()` / 非空（`Mapped[list[Any]]`）/ 无 `server_default`（models.py:167） | ✅ 类型与可空一致（注释标点差异见下行注） |
| `validity` | `enum('VALID','EXPIRING','EXPIRED','UNKNOWN')` / `NO` / `—` / `—` / 说明 `有效期比对结果`（er.md:341） | `enum('VALID','EXPIRING','EXPIRED','UNKNOWN')` / `NOT NULL` / 无默认 / COMMENT `有效期比对结果`（DDL:31） | `Enum("VALID","EXPIRING","EXPIRED","UNKNOWN", name="ocr_result_validity", native_enum=True, validate_strings=True, length=8)` / 非空 / 无默认（models.py:168-180） | ✅ 一致（枚举值、顺序、宽度 8 见 models.py:177 逐字 `# 最长值 EXPIRING = 8 个字符`） |
| `category_match` | `tinyint(1)` / `NO` / `—` / `0` / 说明 `经营范围/类目比对是否匹配`（er.md:342） | `tinyint(1)` / `NOT NULL` / `DEFAULT 0` / COMMENT `经营范围/类目比对是否匹配`（DDL:32） | `Boolean()` / 非空 / `server_default=text("0")`（models.py:181-185） | ✅ 一致（`tinyint(1)`↔`Boolean()` 的映射口径在 models.py:22 逐字：``tinyint(1)`` | `Boolean()`（MySQL 里 `BOOL` 就是 `tinyint(1)` 的同义词）） |
| `summary` | `varchar(255)` / `NO` / `—` / `—` / 说明 `一句话核验结论（面向人工核验）`（er.md:343） | `varchar(255)` / `NOT NULL` / 无默认 / COMMENT 同（DDL:33） | `String(255)` / 非空 / 无默认（models.py:186） | ✅ 一致 |
| `suggestions_json` | `JSON` / `YES` / `—` / `NULL` / 说明 `人工核验提示（如「有效期不足 90 天」）`（er.md:344） | `json` / `NULL` / `DEFAULT NULL` / COMMENT 同（DDL:34） | `JSON()` / 可空（`Mapped[list[Any] \| None]`）/ 无 `server_default`（models.py:187） | ✅ 一致（可空列不写 `server_default` 的口径见 models.py:45-46） |
| `needs_manual_review` | `tinyint(1)` / `NO` / `—` / `0` / 说明 `识别置信度不足 → 转人工核验兜底（C8）`（er.md:345） | `tinyint(1)` / `NOT NULL` / `DEFAULT 0` / COMMENT `识别置信度不足 -> 转人工核验兜底（C8）`（DDL:35） | `Boolean()` / 非空 / `server_default=text("0")`（models.py:188-192） | ✅ 一致 |

**列注释/说明的逐字差异（仅标点，非结构）**

- `fields_json`：er.md:340 用半角括号 `value(脱敏)`、`confidence(0~1)`；DDL:30 用全角 `value（脱敏）`、`confidence（0~1）`。
- `needs_manual_review`：er.md:345 用箭头 `→`；DDL:35 用 ASCII `->`。
- **models.py 侧无任何列/表 COMMENT 镜像**：models.py:54 逐字 `列/表 COMMENT 未镜像（工单未要求，见 Task 3.2 报告的遗留问题一节）。`
- **本表无其它索引**：DDL:36 只有 `PRIMARY KEY (task_id)`；models.py:194-195 `__table_args__ = ()`；er.md:480 逐字 `索引：PRIMARY KEY(task_id)；无需附加索引（仅按任务号访问）。`
- **§7.2 补充约束（er.md:481）**逐字：`约束：`needs_manual_review` 或通道失败（4003）→ 转人工核验队列，不阻塞入驻流程；图像模糊 → 提示重传。`
- **本表没有指向 `ai_task` 的物理外键**（DDL:14-23 逐条说明理由；er.md §7.2 er.md:479 只写 `主键（策略）：task_id（= 任务号），与 ai_task 同月同分片，1:1 查询不跨分片。`）。

### B8. 契约字段 ↔ 表列逐字段映射

| 契约字段（camelCase） | 契约出处 | 表列（snake_case） | 表出处 | 映射是否成立 |
|---|---|---|---|---|
| `OcrResult.fields[]` | openapi.yaml:759-763 | `ocr_result.fields_json` | DDL:30 / er.md:340 / models.py:167 | ✅（数组整体入 JSON 列） |
| `OcrResult.matchResult.validity` | openapi.yaml:737-741 | `ocr_result.validity` | DDL:31 / er.md:341 / models.py:168 | ✅ |
| `OcrResult.matchResult.categoryMatch` | openapi.yaml:742-745 | `ocr_result.category_match` | DDL:32 / er.md:342 / models.py:181 | ✅ |
| `OcrResult.matchResult.summary` | openapi.yaml:746-749 | `ocr_result.summary` | DDL:33 / er.md:343 / models.py:186 | ✅ |
| `OcrResult.matchResult.suggestions` | openapi.yaml:750-754 | `ocr_result.suggestions_json` | DDL:34 / er.md:344 / models.py:187 | ✅（数组整体入 JSON 列；契约侧可选 ↔ 表侧可空，一致） |
| `OcrResult.needsManualReview` | openapi.yaml:766-769 | `ocr_result.needs_manual_review` | DDL:35 / er.md:345 / models.py:188 | ✅ |
| `TaskResult.taskId` / `type` / `status` / `progress` / `errorCode` / `createdAt` / `finishedAt` | openapi.yaml:800-839 | **不在 `ocr_result`**，在 `ai_task`：`task_id` / `type` / `status` / `progress` / `error_code` / `created_at` / `finished_at` | DDL:22-32 / er.md:323-333 / models.py:104-151 | ✅（落在另一张表，靠 `task_id` 1:1） |

- **契约有而表没有的字段**：在 `OcrResult` 这一结构内 —— **无**（A1/A2/A3 的 9 个叶子字段全部有对应列或列内 JSON 元素）。
- **表有而契约没有的字段**：`ocr_result.task_id`（DDL:29 / er.md:339 / models.py:166）。契约的 `OcrResult`（openapi.yaml:755-769）**内部不含** `taskId`；任务号只在 `TaskResult` 顶层（openapi.yaml:802-807）。该列在表侧是主键、且是分片路由键（er.md:479、DDL:29 注释 `= ai_task.task_id，1:1 同月分片`）。
- 映射后每列的可空性 ↔ 契约必填性对照：`fields`/`matchResult` 必填 ↔ `fields_json`/`validity`/`category_match`/`summary` 均 `NOT NULL`（一致）；`needsManualReview` 契约不必填 ↔ 表列 `NOT NULL DEFAULT 0`（**契约允许该字段缺席，表侧恒有值**——这是「可选 ↔ 非空有默认」的形态，非冲突，记录备查）。

### B9. 承载结构化字段的列是否 JSON、是否与契约 `fields[]` 同构

**是 JSON 列**：DDL:30 `json NOT NULL`；models.py:167 `mapped_column(JSON(), nullable=False)`；er.md:340 类型列 `JSON`。

**同构性只在「文档/注释声明层」成立，在「类型/约束层」无强约束**：

| 层次 | 出处 | 逐字原文 |
|---|---|---|
| DDL 列注释（声明同构） | deploy/sql/ddl/11_ocr_result.template.sql:30 | `COMMENT '结构化提取字段；OcrField = {fieldName, value（脱敏）, confidence（0~1）}'` |
| er.md §6.2（声明同构） | er.md:340 | `结构化提取字段；OcrField = {fieldName, value(脱敏), confidence(0~1)}` |
| ER 图注释（声明同构） | er.md:35 | `json fields_json "结构化提取字段,单字段value脱敏+confidence"` |
| ORM 注解（无结构约束） | src/aicore/repository/models.py:167 | `fields_json: Mapped[list[Any]] = mapped_column(JSON(), nullable=False)` |
| ORM 类型别名说明（为何是 `list[Any]`） | src/aicore/repository/models.py:79-82 | `type JsonValue = dict[str, Any] \| list[Any]` / `数组型列收窄到 list[Any]` |
| ORM 未镜像 COMMENT | src/aicore/repository/models.py:54 | `列/表 COMMENT 未镜像（工单未要求，见 Task 3.2 报告的遗留问题一节）。` |
| 代码侧「原样落库」的设计意图 | src/aicore/provider/results.py:56-58 | `#: 结构化字段单条。键名与 openapi.yaml:708-726 的 OcrField 逐字一致` / `（fieldName / value / confidence），以便本结构原样落 ocr_result.fields_json` / `（er.md §6.2：「OcrField = {fieldName, value(脱敏), confidence(0~1)}」）。` |
| 代码侧 OcrField 定义 | src/aicore/provider/results.py:63-72 | `class OcrField:` / `fieldName: FieldName  # noqa: N815 —— 跨服务契约字段名，逐字取自 openapi.yaml 的 OcrField` / `value: str`（L71）/ `confidence: float | None = None`（L72） |
| 测试夹具（**键名与声明不同构**） | tests/repository/test_repos.py:146 | `fields_json=[{"name": "营业执照", "value": "911301********1234"}],` |
| 测试断言（同上） | tests/repository/test_repos.py:1026 | `assert got.fields_json == [{"name": "营业执照", "value": "911301********1234"}]` |

**结论**：`fields_json` **是 JSON 列**（✅）；它与契约 `fields[]` 的同构性**只在 DDL/er.md 注释与 provider 层 docstring 中被声明**，数据库与 ORM 层无 schema 约束（`list[Any]`）；且仓库内**现存的唯一夹具**（tests/repository/test_repos.py:146、1026）用的是 `{"name": ...}`（非 `fieldName`）且无 `confidence`，与上述声明的同构口径不一致（列 §D）。

### B10. `needs_manual_review` 的类型对应与「何时置 1」

**类型对应**：表侧 `tinyint(1) NOT NULL DEFAULT 0`（DDL:35 / er.md:345），ORM 侧 `Boolean() nullable=False server_default=text("0")`（models.py:188-192）；契约侧 `needsManualReview: type: boolean`（openapi.yaml:766-769），**不在 `OcrResult.required`**（openapi.yaml:757）。映射口径在 models.py:22 定档：`` `tinyint(1)` | `Boolean()`（MySQL 里 `BOOL` 就是 `tinyint(1)` 的同义词） ``。

**er.md 有没有规定何时置 1**：**只有定性规定，没有量化阈值，也没有规定用哪一个置信度**。

- er.md:345 说明列逐字：`识别置信度不足 → 转人工核验兜底（C8）`（同 DDL:35 注释、ER 图 er.md:40 `boolean needs_manual_review "置信度不足转人工核验兜底"`）。
- er.md:481（§7.2 约束）逐字：`needs_manual_review 或通道失败（4003）→ 转人工核验队列，不阻塞入驻流程；图像模糊 → 提示重传。`
- 契约侧只有一句话（openapi.yaml:768）：`识别置信度不足，需转人工核验兜底`。
- **`er.md` 未规定**「低于哪个阈值置 1」，也**未规定**用「字段级最低置信度」还是「通道级置信度」判定（契约里 `confidence` 同时存在于 `OcrField`（逐字段，openapi.yaml:726-732）与 provider 的通道级 `ProviderResult.confidence`（src/aicore/provider/results.py:155-163），而 `MatchResult`/`OcrResult` 内**没有**承载置信度的字段）。
- 相邻已定档的量化值只有**分级阈值**（不是本字段判据）：er.md:301 `置信度分级阈值 | ✅ 已定（2026-09-11）：HIGH ≥0.9 / MEDIUM 0.7~0.9 / LOW <0.7 | 已定档，工作台运营期可调`；er.md:170 同口径。
- 【代码现状】现有唯一实现处 `src/aicore/service/ocr_match.py` 为空；`needs_manual_review` 的**现有**计算在置信度分级函数里（非 OCR 结果装配）：`src/aicore/service/task/confidence.py:206-209` 逐字 `return ConfidenceVerdict(` / `level=level,` / `needs_manual_review=level is None or level is ConfidenceLevel.LOW,` / `)`；其 docstring L193-199 逐字给出判据：`level is None（通道没给置信度）⇒ True` / `level is LOW ⇒ True` / `HIGH / MEDIUM ⇒ False`。该函数**没有任何调用点写入 `ocr_result`**（`service/ocr_service.py:1` 为空壳；`api/tasks.py:29-30` 逐字 `result 是**本任务边界内**为空，SUCCEEDED 时该字段由 Task 5.6 按 ai_task.type 取对应结果结构填充`）。

### B11. `ai_task` 表里与本次相关的列 + 现有代码写入者

**三源列定义（逐字）**

| 列 | er.md §6.1（类型 / 空 / 默认 / 说明行号） | DDL 10（类型 / 可空 / 默认 / 行号） | models.py（类型 / 可空 / 默认 / 行号） | 注释逐字 |
|---|---|---|---|---|
| `progress` | `int UNSIGNED` / `NO` / `0` / 说明 `进度百分比 0~100`（er.md:328） | `int unsigned` / `NOT NULL` / `DEFAULT 0` / COMMENT `进度百分比 0~100`（DDL:27） | `_unsigned_int()` / 非空 / `server_default=text("0")`（models.py:134-138） | er.md:328 = DDL:27 |
| `error_code` | `varchar(16)` / `YES` / `NULL` / 说明 `FAILED 业务码：4003 通道失败已转人工 / 5002 依赖超时`（er.md:329） | `varchar(16)` / `NULL` / `DEFAULT NULL` / COMMENT `FAILED 业务码：4003 通道失败已转人工 / 5002 依赖超时`（DDL:28） | `String(16)` / 可空 / 无 `server_default`（models.py:139） | er.md:329 = DDL:28 |
| `model_meta` | `JSON` / `YES` / `NULL` / 说明 `**模型/Prompt 血缘（2026-09-16 增）**：{channel, provider, modelVersion, promptVersion, thresholds（high/medium）}；满足 PRD §4「依据什么模型」可追溯`（er.md:330） | `json` / `NULL` / `DEFAULT NULL` / COMMENT `模型/Prompt 血缘：{channel, provider, modelVersion, promptVersion, thresholds（high/medium）}`（DDL:29） | `JSON()` / 可空（`Mapped[dict[str, Any] \| None]`）（models.py:140） | 见左（DDL 去掉了「2026-09-16 增」等） |
| `is_eval_sample` | `tinyint(1)` / `NO` / `0` / 说明 `**固定评估集样本标记（2026-09-16 增）**：模型/Prompt/阈值改动前后的准确率回归基线`（er.md:331） | `tinyint(1)` / `NOT NULL` / `DEFAULT 0` / COMMENT `固定评估集样本标记：模型/Prompt/阈值改动前后的准确率回归基线`（DDL:30） | `Boolean()` / 非空 / `server_default=text("0")`（models.py:141-145） | 见左 |
| `finished_at` | `datetime(3)` / `YES` / `NULL` / 说明 `完成时间（终态时）`（er.md:333） | `datetime(3)` / `NULL` / `DEFAULT NULL` / COMMENT `完成时间（终态时）`（DDL:32） | `_datetime_ms()` / 可空（models.py:151） | 见左 |

**谁会在现有代码里写它们**（逐处）

| 列 | 写入点（文件:行号） | 写入值 |
|---|---|---|
| `progress` | `service/task/submit.py:202`（受理插入） | `progress=0` |
| `progress` | `repository/task_lease_store.py:251` → `BEGUN_PROGRESS`（常量定义 L169-170 逐字 `BEGUN_PROGRESS: Final = 1`） | `1` |
| `progress` | `repository/task_lease_store.py:274`（`mark_succeeded` 形参，L266 逐字 `progress 由调用方给（执行器传 100），本方法不写死`）；实参来自 `core/task_runner.py:1214` `progress=SUCCEEDED_PROGRESS`（常量 L172-173 逐字 `FINISHED_PROGRESS: Final = 100`） | `100` |
| `progress` | `repository/task_lease_store.py:307-313`（`mark_failed` 先读回现值再写回；L292-303 登记为「写回旧快照，不是原子地保持原值」，并注明真 MySQL 实测过**丢失更新**） | 读回的旧值 |
| `progress` | `repository/task_lease_store.py:340` → `REQUEUED_PROGRESS`（L175-176 逐字 `REQUEUED_PROGRESS: Final = 0`） | `0` |
| `progress`（唯一 SQL 出口） | `repository/task_repo.py:34-76` `status_update_statement(...)`：L69-73 逐字 `values: dict[str, object] = {` / `"status": status,` / `"progress": progress,` / `"finished_at": finished_at,` / `}`；调用方 `update_status`（L131-172） | — |
| `error_code` | `repository/task_lease_store.py:284`（`mark_failed(error_code: str, ...)`）+ L315 `error_code=error_code`（唯一写入点） | `'4003'` / `'5002'`（实参来自 `core/task_runner.py:1189-1194`：L1193 逐字 `error_code=str(error.code),`；`task_runner.py:1135` 逐字 `error_code MUST 取异常自带的 AiCoreError.code，MUST NOT 由本层猜`） |
| `error_code`（SQL 拼装规则） | `repository/task_repo.py:74-75` 逐字 `if error_code is not None:` / `values["error_code"] = error_code`（L64-66 逐字：不传时列集合仍是三列） | — |
| `error_code`（**不清空**） | `repository/task_lease_store.py:327-333` 逐字 `**不清 error_code**（工单 §2.6 的定档口径，本实现照此）` | 重排时保留原值 |
| `finished_at` | `repository/task_lease_store.py:275`（成功终态传值，实参 `core/task_runner.py:1215` `finished_at=self.now()`）、L314（失败终态传值） | 终态时刻 |
| `finished_at` | `repository/task_lease_store.py:252`（`begin_attempt` 写 `None`）、L341（`requeue` 写 `None`）；L363-364 逐字 `finished_at=None 的语义是**写 NULL**：requeue / begin_attempt 都不是终态，er.md §6.1 L298 明确 finished_at 只在终态时才有值` | `NULL` |
| `finished_at`（读取校验） | `api/tasks.py:197` 逐字 `finishedAt=_utc_iso(snapshot.finished_at) if is_terminal(snapshot.status) else None,` | — |
| `is_eval_sample` | `service/task/submit.py:205`（**唯一**写入点）逐字 `is_eval_sample=False,`；L177 逐字 `| is_eval_sample | False：固定评估集样本由取样流程标记，不在提交期决定 | §6.1 L296 |` | `0` |
| `is_eval_sample`（**无置 1 者**） | `grep is_eval_sample src/` 的全部命中：`models.py:141`、`models.py:157`（索引 `idx_eval`）、`service/task/query.py:22`（输出白名单，明确不进快照）、`submit.py`（上列）、`repository/base.py:140`（注释）、`repository/task_repo.py:52`（注释） | 无任何代码置 `1` |
| `model_meta` | `service/task/submit.py:204`（**唯一**写入点）逐字 `model_meta={MODEL_META_THRESHOLDS_KEY: dict(thresholds)},`；L176 逐字 `| model_meta | **只放阈值快照** {"thresholds": {...}}（见下） | §6.1 L295 + spec.md:128 |`；L185-187 逐字 `另外四个血缘键（channel / provider / modelVersion / promptVersion）**要等真正调用通道之后才知道**，故这里**只**写 thresholds 一个键——第 5 组拿到 ProviderResult.identity 后用 ProviderIdentity.as_model_meta() 合并写回。` | `{"thresholds": {...}}` |
| `model_meta`（回写能力已备但无调用者） | `provider/results.py:118-119` `as_model_meta()`；`provider/mock.py:347-360`、`deepseek.py:188-194`、`cloud_ocr.py:192-197`、`cloud_vision.py:171-176` 各自 `model_meta` 委托它 | 无调用点写入库 |
| `model_meta`（禁止整行覆盖） | `repository/task_repo.py:51-53` 逐字 `三个列名 MUST 逐个写出来，MUST NOT 用 session.merge(entity) 这类整行覆盖写法：merge 会把内存里那份实体的 created_at / model_meta / is_eval_sample 一起写回，等于拿调用方手里的旧快照覆盖库里的现状（model_meta 是血缘快照，覆盖掉再也回不来）。` | — |

### B12. `ai_task` 里到底有没有存 OCR 的输入（`image_key` / 入参 JSON）

**没有。** `ai_task` 既没有 `image_key` 也没有任何入参 JSON / `doc_type` / `scene` 列。逐字证据：

1. **DDL 全部列**（deploy/sql/ddl/10_ai_task.template.sql:21-32，逐字 11 列）：
   `task_id` / `account_id` / `idem_key` / `type` / `status` / `progress` / `error_code` / `model_meta` / `is_eval_sample` / `created_at` / `finished_at` —— **无 image_key、无 payload/input/params JSON、无 doc_type、无 scene**。
2. **er.md §6.1 数据字典全部行**（er.md:323-333）同样只有上述 11 列，逐字，无输入列。
3. **ORM 全部属性**（src/aicore/repository/models.py:104-151）同样只有上述 11 列，逐字，无输入列。
4. **入参在提交路径被显式丢弃**（api/ocr.py:36-41，逐字）：
   `### 3. scene 只校验、不落库` / `er.md §6.1 的 ai_task **没有** scene 列，ocr_result 也没有；本任务 MUST NOT 为它新增列（会撞 Task 3.6 的三源比对——er.md ↔ DDL ↔ models.py）。故 scene 经枚举校验后**即丢弃**，既不进 ai_task 也不传给编排（提交编排不消费它）。`
5. **`image_key` 只作为幂等键的派生输入，不进库**（service/task/submit.py:151-152，逐字）：
   `digest = hashlib.sha256(f"{image_key}\x00{doc_type}".encode()).hexdigest()` / `return digest[:_DERIVED_IDEM_KEY_LENGTH]`；同一事实在 submit.py:237 逐字登记：`` `image_key` / `doc_type` 也因此不是摆设：它们正是派生分支的输入 ``。
6. **落库行的构造器只给 11 列**（service/task/submit.py:196-208，逐字）：
   `return AiTask(` / `task_id=new_id("task", at=now),` / `account_id=account_id,` / `idem_key=idem_key,` / `type=task_type,` / `status=PROCESSING,` / `progress=0,` / `error_code=None,` / `model_meta={MODEL_META_THRESHOLDS_KEY: dict(thresholds)},` / `is_eval_sample=False,` / `created_at=now,` / `finished_at=None,` / `)` —— **`image_key` / `doc_type` / `scene` 均不在其中**（形参有 `image_key`（submit.py:215）但只用于 L276 计算幂等键）。
7. **全库检索 `image_key` 的落库位置只有另外两张表**（与 OCR 无关的 K-03/K-04）：
   - `models.py:255` `image_keys_json: Mapped[list[Any]] = mapped_column(JSON(), nullable=False)`（`vision_review`）；
   - `models.py:485` `image_key: Mapped[str] = mapped_column(String(255), nullable=False)`（`vision_qa_log`）；
   - `models.py:166-192`（`ocr_result`）**无任何 image 列**。
8. **OCR 输入亦未落到 `ocr_result`**：`ocr_result` 全部 7 列见 B7（DDL:29-35 / er.md:339-345 / models.py:166-192），无 `image_key`、无 `doc_type`、无 `scene`。
9. **AICORE 侧对图像只允许存 OSS 对象键、且未要求 OCR 场景留存**：er.md:141 逐字 `%% image_keys 仅存 OSS 对象键,原始图像不落 AICORE（R-05 脱敏前置、数据不出域）`；er.md:454（§6.10 辅助结构）逐字 `OSS 对象（imageKey） | 图像 | 原始图像前端直传；AICORE 仅存对象键；脱敏后送视觉模型`——均未规定把 `imageKey` 写入 `ai_task`/`ocr_result`。
10. **Redis 热态镜像也未规定存入参**：er.md:450 逐字 ``task:{task_id}（Redis Hash） | 热态镜像 | 进度/状态/结果缓存，TTL 7 天★；终态可只读缓存``。

**结论（逐字口径）**：`ai_task` 表里**没有**存 OCR 的输入（无 `image_key`、无入参 JSON）。唯一残留的间接痕迹是 `ai_task.idem_key`（`varchar(64)`，er.md:325 / DDL:24 / models.py:106），当请求未带 `Idempotency-Key` 头时它是 `sha256("<image_key>\x00<doc_type>")` 的**前 32 位十六进制**（submit.py:151-152、submit.py:17 表格行逐字 `| 没给（或缺省 / 纯空白） | sha256("<image_key>\x00<doc_type>") 的 hex 前 32 位 |`）——即输入内容不可从库中还原。

---

## C. 现状

### C13. `src/aicore/api/tasks.py` 现在怎么渲染 `result` + 自述边界

**渲染方式：恒为 `None`（`result` 字段被硬编码为 `None`）**，逐处：

- 模型定义（api/tasks.py:95-118）：L115 逐字 `    result: None = None`（类型注解就是 `None`，不是 `OcrResult | None`）。
- 装配处（api/tasks.py:185-198，逐字含注释）：
  - L194 `        result=None,`
  - L178-183 `_to_result` docstring 中与 `result` 相关的自述（L179-183）逐字：`    finishedAt **只在终态有值**（openapi.yaml:824 逐字「完成时间（SUCCEEDED/FAILED/MANUAL_REVIEW 时）」）：库列在非终态就是 NULL，这里再按状态校一次是为了挡住「非终态却写了 finished_at」这种脏数据被原样透出——那会让前端把「还在跑」的任务渲染成「已完成」。`
- 模块 docstring 的「三项硬口径」第 3 条（api/tasks.py:28-30），逐字：
  `3. **`result` 恒为 `null`**：`OcrResult` 的装配属 Task 5.6（本任务只做提交与轮询回执骨架）。`
  `   MUST NOT 把它读成「任务永远没有结果」——`result` 是**本任务边界内**为空，`
  `   `SUCCEEDED` 时该字段由 Task 5.6 按 `ai_task.type` 取对应结果结构填充。`
- 模型 docstring 的同口径（api/tasks.py:103-104）逐字：`` `result` 在 `PROCESSING` 与 `FAILED` 时为空（L806 逐字），**本任务恒为 `None`**（见模块 docstring 的已知边界）。``
- 契约字段注释（api/tasks.py:106-108）逐字：`必填集合逐字对齐 L789 的 required: [taskId, type, status, createdAt]：` / `其余四个字段在 schema 里是可选的，故在模型里给默认值——契约的可选性是形状的一部分，` / `把它们写成必填会与 openapi 的 required 列表对不上。`

**它自述的边界（api/tasks.py:32-40，逐字全文）**：

```
32: ## 已知边界（如实登记，MUST NOT 当成已解决）
33:
34: **查询窗口是「当前月」**：`ai_task` 按月分表，而 `taskId` 是「`task_` + UUID」、
35: **不含时间戳**（`er.md` §5.4 L248 定档），故单凭任务号推不出它在哪张月表。
36: 本工单的口径是「本月表」（§2.4 的 3006 一行逐字「`task_id` 在**本月表**内不存在」），
37: 即用**当前时刻**定位分片月。后果：**跨月轮询不成立**——上月提交、下月查询会得到 `404`
38: （任务其实还在上月表里）。要收口需要一个查询窗口（如「当月 + 上月」两次单分片点查，
39: 或一张 `task_id → 月份` 的路由表），那不属本工单，故**没有**在这里自行扩大扫描范围
40: （跨月扫描会撞 `er.md` §5.3「跨月查询禁全表扫描 UNION」）。
```

- 该边界与实现**已不一致**：调用链 `api/tasks.py:145-151 → _load_in_session:171-172 → service/task/query.py:127-143` 实际从 `task_id` 解析月份（query.py:128 逐字 `        month = task_month_of(task_id)`；query.py:138 逐字 `    at = datetime(int(month[:4]), int(month[4:]), 1, tzinfo=UTC)`），且 `now` 形参当前不参与定位（query.py:117-118 逐字 `now 参数因此**只作诊断/未来扩展用**（当前实现不依赖它定位分片）——` / `保留形参是为了不动调用方签名；若你认为该删，MUST 在报告里说明。`）。同一事实的正面用例：`tests/api/test_task_poll.py:112` `def test_poll_finds_a_task_created_in_an_earlier_month(`。列 §D。
- 另有**行号引用失效**（api/tasks.py:3-4 引 `L107-155` / `L787-825`；L100 引 `L798-804`；L101-102 引 `L812-815`；L103 引 `L806`；L106 引 `L789`）——当前 openapi.yaml 的实际位置为 `L107-161` / `L798-839` / `L812-818` / `L826-829` / `L819-820` / `L800`（详见 §D）。

### C14. 现有测试里与 OCR 结果结构相关的用例清单（`tests/` 下）

| 文件 | 用例（行号） | 与 OCR 结果结构的关系 |
|---|---|---|
| `tests/repository/test_ddl_matches_er.py` | `test_every_er_enum_column_is_wired_to_openapi`（:529）、`test_ddl_enum_matches_openapi_enum`（:540）、`test_openapi_enum_values_match_spot_check`（:565）、`test_enum_wiring_is_self_consistent`（:519） | `ocr_result.validity` ↔ openapi `MatchResult.properties.validity.enum` 的接线与逐值比对；接线表 `DDL_ENUM_TO_OPENAPI` 的 key 在 :112，硬编码值集在 :131-136（`VALID`/`EXPIRING`/`EXPIRED`/`UNKNOWN`） |
| `tests/repository/test_ddl_matches_er.py` | `test_ddl_column_order_and_types_match_er`（:418）、`test_ddl_enums_match_er_enums`（:437）、`test_ddl_constraint_names_all_carry_month`（:607）、`test_every_column_and_table_has_chinese_comment`（:753）、`test_common_ddl_conventions`（:741） | `ocr_result` 列序/类型/枚举/COMMENT 的三源一致性与通用约定 |
| `tests/unit/test_models.py` | `test_column_names_and_order_match_ddl`（:488）、`test_column_nullable_matches_ddl`（:508）、`test_enum_values_match_ddl`（:522）、`test_enum_length_is_longest_value`（:533）、`test_server_default_matches_ddl`（:622）、`test_columns_without_ddl_default_have_no_server_default`（:634） | `OcrResult` 的参数化期望值：列序 :89-97（`task_id`/`fields_json`/`validity`/`category_match`/`summary`/`suggestions_json`/`needs_manual_review`）；可空 :200-208；枚举 :293；默认值 :418（`OcrResult: {"category_match": "0", "needs_manual_review": "0"}`） |
| `tests/repository/test_repos.py` | `test_result_and_correction_round_trip_on_the_same_shard`（:1016，夹具 `_result` 在 :142-152） | `OcrRepo.insert`/`get_by_id` 的往返；对 `fields_json`/`validity`/`category_match` 有断言（:1025-1026） |
| `tests/repository/test_repos.py` | `test_sharded_repos_round_trip_on_real_mysql`（:1264）、`test_task_derived_tables_require_shard_key_on_insert`（:570）、`test_repo_logical_tables_match_the_model_metadata`（:589） | 真 MySQL 往返与分片键强制（覆盖 `ocr_result`） |
| `tests/repository/test_schema.py` | `test_three_sources_agree_on_the_happy_path`（:230）、`test_diff_detects_enum_value_change`（:323） | `er.md` ↔ DDL ↔ `models.py` 三源逐列比对（`ocr_result` 在内） |
| `tests/repository/test_schema_consistency.py` | `test_metadata_side_unmutated_is_green`（:227）、`test_mutating_metadata_side_goes_red`（:234） | `models.py` 参与三源比对的**判别力**守卫 |
| `tests/repository/test_apply_ddl_mysql.py` | `test_apply_ddl_creates_all_nine_tables`（:171）、`test_apply_ddl_indexes_match_er_md`（:251） | 建表与索引落地（含 `ocr_result_YYYYMM`） |
| `tests/api/test_task_poll.py` | `_openapi_task_result`（:199）、`test_processing_task_polls_with_empty_result`（:206）、`test_succeeded_task_reports_progress_and_finished_at`（:233）、`test_failed_task_reports_error_code_as_a_string`（:255）、`test_response_fields_match_openapi_required_list`（:466）、`test_response_enums_track_openapi_and_the_state_machine`（:496）、`test_poll_finds_a_task_created_in_an_earlier_month`（:112）、`test_poll_rejects_a_malformed_task_id`（:152） | 轮询回执形状；`result` 为 `None` 的显式断言在 :239、:251（逐字 `assert data["result"] is None, "OcrResult 的装配属 Task 5.6：本任务边界内 result 为空"`） |
| `tests/unit/test_task_registry.py` | `test_result_schemas_exist_in_openapi_components`（:411）、`test_task_result_one_of_covers_declared_result_schemas`（:420）、`test_four_registrations_match_design_table`（:326）、`test_registry_keys_equal_er_md_type_enum`（:377） | `OCR → OcrResult` 的注册表接线（:70 `("OCR", "OcrResult", True, True)`）与 `TaskResult.oneOf` 覆盖性 |
| `tests/unit/test_confidence.py` | `test_none_confidence_is_not_graded_but_goes_to_manual_review`（:158）、`test_zero_confidence_is_graded_low_and_is_indistinguishable_from_none_only_by_level`（:179）、`test_high_confidence_does_not_clear_the_manual_review_flag_of_low_confidence`（:324）、`test_verdict_has_no_field_that_could_skip_human_confirmation`（:295） | `needs_manual_review` 的**判据语义**（独立于 `ocr_result` 表） |
| `tests/api/test_confidence_grading.py` | `test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet`（:315，正文含「缓期」说明在 :321-332） | **自过期判据**：今天断言 M1 无 OCR 处理器；第 5 组注入真处理器后自动变红，要求补两条端到端断言（:332 逐字 `请补两条端到端判据（① ocr_result.needs_manual_review ② 分级随输出返回），`） |
| `tests/support/db_sandbox.py` | 夹具注册（:44、:57 `"ocr_result": OcrResult,`） | 测试库表清单（决定判据能落在哪些表上） |
| `tests/structural/test_no_manual_review_writes.py` | `test_no_code_path_writes_the_manual_review_status`（:100）、`test_manual_review_write_guard_discriminates`（:122） | 状态机侧守卫（`MANUAL_REVIEW` 无写入者，与 `needs_manual_review` 字段是两件事，见 tasks.md:62） |

> 组 5 工单侧对应项（`openspec/changes/implement-aicore-service/tasks.md:59-69`）：`5.1`~`5.8` 全部仍为未勾选 `[ ]`；其中 `5.3`（字段提取，:64）、`5.4`（有效期/类目比对，:65）、`5.5`（转人工路径，:66）、`5.6`（结果回执，:67）直接对应上表的落点。

---

## D. 文档之间不一致 / 未规定清单

### D1. 未规定清单

| 编号 | 未规定事项 | 已核的候选出处（均未规定） | 跨文档出现的相关数字（**不构成本规定**） |
|---|---|---|---|
| U1 | `EXPIRING`（临期）的**判定阈值** | openapi.yaml:740（只有 enum）、er.md:341、er.md:36、DDL:31、tasks.md:65、spec.md:44/49、src/aicore/service/ocr_match.py:1（空） | openapi.yaml:752 / er.md:344 / DDL:34 的 **example/注释**「有效期不足 90 天」；`docs/待评审事项汇总.md:28`「B-06 证照临期提前 30 天★」；同文件:165「提前 N 天未定」；`services/cred/docs/er.md:262`「提前 N 天…评审 + 运行标定」；`docs/design/产品设计文档.md:1000`「资质临期 \| 证照有效期 ≤30 天」（A4 预警口径） |
| U2 | `categoryMatch` 的**判定规则**（拿哪个字段与什么比） | openapi.yaml:742-745、er.md:342、er.md:478、DDL:32、PDD:1092/1096/1098、tasks.md:65、src/aicore/service/ocr_match.py:1（空） | 另：openapi.yaml:702-713 的 `OcrRequest` **无「申报类目」入参**，故「比什么」在契约侧无落点 |
| U3 | `summary` / `suggestions` 的**生成主体**（模型产出 / 规则产出 / 由谁拼装） | openapi.yaml:746-754、er.md:343-344、DDL:33-34、tasks.md:65、src/aicore/service/*.py（`ocr_match.py` / `ocr_service.py` 均为 1 行占位） | PDD 全文无 `summary` / `suggestions` 命中 |
| U4 | `needs_manual_review` **置 1 的量化阈值**，以及用「字段级最低置信度」还是「通道级置信度」判定 | er.md:345（只定性 `识别置信度不足 → 转人工核验兜底（C8）`）、er.md:481、openapi.yaml:766-769；`er.md:301`/`er.md:170` 只定档**分级**阈值（0.9/0.7），未把它指定为 `needs_manual_review` 的判据 | 契约同时存在两种置信度：`OcrField.confidence`（openapi.yaml:726-732，逐字段）与 provider 通道级 `ProviderResult.confidence`（src/aicore/provider/results.py:155-163）；`MatchResult`/`OcrResult` 内无置信度字段 |
| U5 | `imageKey` / `docType` / `scene` 等 OCR 入参的**留存要求** | er.md §6.1（:323-333）与 §6.2（:339-345）无输入列；openapi `OcrRequest`（:702-713）未规定入参留痕；er.md:141/454 只规定「图像仅存 OSS 对象键」 | 见 B12：现状为**不落库**（api/ocr.py:36-41 显式登记「即丢弃」） |

### D2. 冲突清单（文档之间 / 文档与代码之间）

| 编号 | 冲突 | A 侧（逐字 + 出处） | B 侧（逐字 + 出处） |
|---|---|---|---|
| C1 | **`task_id` 是否内嵌创建月 / 跨月轮询是否成立** | `er.md` §5.4 v1.3（er.md:257-267）逐字 `**定档口径**：task_id = task_ + YYYYMM + UUID hex，**总长恒 32**`、`于是 task_id **自描述分片月**：轮询、结果表 1:1 查询、纠错表 1:N 查询都只需**一次**`；openapi.yaml:121-124 逐字 `形态 task_ + 创建月 YYYYMM + UUID hex，**总长恒 32**`、`**月份内嵌在任务号里**：本服务据此直接定位该月的分片表，故跨月轮询成立（上月提交的任务下月仍可查）`；`src/aicore/core/idgen.py:12`、:121（`def task_month_of(task_id: str) -> str:`）；`src/aicore/service/task/query.py:26-35`、:109-118 | `src/aicore/api/tasks.py:34-40` 逐字 `**查询窗口是「当前月」**：ai_task 按月分表，而 taskId 是「task_ + UUID」、**不含时间戳**（er.md §5.4 L248 定档），故单凭任务号推不出它在哪张月表。`、`后果：**跨月轮询不成立**——上月提交、下月查询会得到 404`；`src/aicore/repository/sharding.py:30-33` 逐字 `**月份只从业务字段算（S5）**：ocr_result / ocr_correction 的月份由 task_id 对应任务的 created_at 决定——task_id 是「task_ + UUID」，**不含任何内嵌时间戳**（er.md §5.4 L248），故调用方 MUST 传入该任务的 created_at；本模块 MUST NOT 尝试从 task_id 里解析月份。`；`sharding.py:283-285` 同口径；`src/aicore/repository/ocr_repo.py:6-10` 逐字 `而 task_id 是 task_ + UUID、**不含任何内嵌时间戳**（er.md §5.4）…且 MUST NOT 从 task_id 里解析月份` |
| C2 | **`ocr_result` 写入时「分片月从哪来」的两套口径**（C1 的直接后果） | `src/aicore/service/task/query.py:128`、:138（从 `task_id` 解析月份构造 `ShardKey`） | `src/aicore/repository/ocr_repo.py:34-46` 逐字 `**偏离工单**：工单给的签名是 insert(self, session, entity)，但本表没有业务时间列…故补一个**必填关键字** shard：它是本表唯一的月份来源。`；`src/aicore/repository/sharding.py:32-33`（MUST 传 `created_at`、MUST NOT 从 `task_id` 解析） |
| C3 | **`OcrField.confidence` 的必填性** | openapi.yaml:716 逐字 `required: [fieldName, value, confidence]`；tasks.md:64 逐字 `fields[] 含 fieldName / value（脱敏输出）/ confidence` | `src/aicore/provider/results.py:72` 逐字 `confidence: float | None = None`（L66-68 逐字 `confidence 可空：通道未给出该字段置信度时保持 None，**MUST NOT** 补 0`）；`src/aicore/provider/cloud_ocr.py:271-272` 逐字 `confidence 缺失补 None（MUST NOT 补 0）` |
| C4 | **`fields_json` 与契约 `fields[]` 的同构口径 vs 仓库内唯一夹具** | DDL:30 / er.md:340 / er.md:35 声明 `OcrField = {fieldName, value（脱敏）, confidence（0~1）}`；`src/aicore/provider/results.py:56-58` 声明「键名逐字一致…原样落 `ocr_result.fields_json`」 | `tests/repository/test_repos.py:146` / :1026 使用 `{"name": "营业执照", "value": "911301********1234"}`（键为 `name`、无 `confidence`）；`src/aicore/repository/models.py:167` 注解为 `Mapped[list[Any]]`（无结构约束）；`models.py:54` 逐字 `列/表 COMMENT 未镜像` |
| C5 | **DDL 的「设计文档 L290」引用不成立** | `deploy/sql/ddl/11_ocr_result.template.sql:15-17` 逐字 `1) 设计文档 L290 明确要求「ocr_result.task_id -> ai_task.task_id 不建物理外键」——` | `er.md:290` 是**空行**（er.md:289 为 §5.5 的审计条目，er.md:291 为 `### 5.6 演进步骤`）；`er.md` 全文（含 §4 关系说明 er.md:185、§7.2 er.md:479）**没有任何**「ocr_result.task_id 与 ai_task 不建物理外键」的成句规定（`grep 外键 er.md` 的 18 处命中中无此句） |
| C6 | **`ocr_result` 是否建表级约束的表述强度** | `er.md:481` 逐字 `约束：needs_manual_review 或通道失败（4003）→ 转人工核验队列，不阻塞入驻流程；图像模糊 → 提示重传。`（行为约束） | DDL:36 只有 `PRIMARY KEY (task_id)`（无 FK/无 CHECK）；`models.py:194` 逐字 `# DDL 里本表只有 PRIMARY KEY(task_id)，无其他索引与外键（同月分片的一致性靠路由保证）。` → 行为约束**无结构承载**（事实陈述） |
| C7 | **组 5 工单 `5.2` 与代码现状重叠** | `openspec/changes/implement-aicore-service/tasks.md:63` 逐字 `- [ ] 5.2 实现 POST /aicore/ocr 提交接口（按 openapi.yaml v1.1.0 契约：入参 imageKey / docType / scene，出参 TaskAccepted；支持 Idempotency-Key 头）；验证：契约字段与 openapi.yaml 逐项比对一致、OpenAPI 响应结构校验用例通过` | 该接口**已存在**：`src/aicore/api/ocr.py:1`（docstring 逐字 `证照 OCR 提交（K-01）。Task 4.5.`）、`src/aicore/api/ocr.py:211-261`（提交实现）；`tasks.md:44` 已勾选 `- [x] 4.6`（注册表 `OCR` → `service.ocr_service`） |
| C8 | **OCR 提交接口的状态码** | openapi.yaml:62-63 逐字 `'200':` / `description: 受理成功，返回任务号（异步处理）` | `src/aicore/api/ocr.py:9-17` 逐字 `### 1. HTTP 202（而不是 openapi 里写的 '200'）` / `控制者裁定，已在 ledger 登记…`（并注明「若前端契约测试按 200 断言会红」） |
| C9 | **代码注释里的行号引用已漂移**（不影响语义，但使「出处」不可点验） | `api/tasks.py:3-4` 引 `L107-155`/`L787-825`；`api/tasks.py:100` 引 `L798-804`；`api/tasks.py:103` 引 `L806`；`api/tasks.py:106` 引 `L789`；`api/ocr.py:3` 引 `OcrRequest（L696-707）`、`TaskAccepted（L774-786）`；`api/ocr.py:234` 与 `submit.py:19` 引 `er.md:290`；`submit.py:88`/`:22` 引 `§6.1 L290`；`repository/task_lease_store.py:20` 引 `er.md §6.1 L284-298`；`core/task_runner.py:7` 引 `§6.1 L284-298`；`service/task/confidence.py:144` 引 `er.md:301` | 实际位置：openapi `TaskResult` = **L798-839**、`result.description` = **L819-820**、`progress` = **L812-818**、`required` = **L800**；`OcrRequest` = **L702-713**、`TaskAccepted` = **L780-797**；`er.md` 幂等句 = **L174**（非 L290）、`idem_key varchar(64)` = **L325**、§6.1 = **L319-333**、置信度阈值 = **L301**（此条命中）、`er.md` 读写分离 = **L287**（`submit.py:266` 引 `er.md:287` 命中） |
| C10 | **`er.md:248` 被当作「task_id 不含时间戳」的依据（C1 的引用根因）** | `api/tasks.py:35`、`sharding.py:32`、`ocr_repo.py:7` 均引 `er.md §5.4 L248` | `er.md:248` 逐字为 `- 分表路由一律以业务字段 created_at/task_id 所在月为准，**不依赖毫秒级内嵌时间戳**（无时钟回拨风险面）。`；而 `er.md:269-273`（同节）逐字澄清 `**与 L248「不依赖任何内嵌时间戳」的关系（口径澄清，不是推翻）**：本条禁的是 **雪花式毫秒时间戳**…而 YYYYMM 是**创建时由 created_at 冻结进字符串的业务标签**，此后**永不再从时钟推导**` → 引用方把「禁毫秒时间戳」读成了「task_id 不含月份段」 |

### D3. 附：本文件未回答/无落点的事项（如实登记，避免被当成已核）

- `MatchResult` 的 `suggestions` 在契约侧**无 example**（openapi.yaml:750-754），仅有 description 中的两条文案例子。
- `OcrResult` 与表列之间**没有**任何「字段级同构判据」存在：`tests/` 下无 `fieldName`/`confidence` 相关的 `fields_json` 结构断言（`grep fields_json tests/` 的命中仅 tests/unit/test_models.py（列名/可空）、tests/repository/test_repos.py:146/1026（`name` 键夹具）、tests/repository/test_ddl_matches_er.py:636（DDL 注释解析））。
- `EXPIRING` 的阈值在**任何** 已核文档中都没有写成规则句；§D1/U1 列出的 30 天 / 90 天两处数字分别属于 CRED/A4 预警域与 example 文案，本文件不对其适用性作判断。
