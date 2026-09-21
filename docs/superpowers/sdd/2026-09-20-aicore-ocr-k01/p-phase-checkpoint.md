# 第 5 组（K-01 证照 OCR）**P 阶段检查点** —— 请用户确认后进 G

> 计划：`docs/superpowers/plans/2026-09-20-aicore-ocr-k01.md`（Task 1~9；P = Task 1/2/4/3，G = Task 5~9）
> 台账：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/progress.md`（含全部裁定与代价）
> 分支：`feature/aicore-ocr-k01`（worktree `.worktrees/aicore-architecture`），最新提交 `0a0d8f3` + 台账提交
> **本文件 = 计划里承诺的「P 阶段停下等用户确认」那一停的交接件。**

## 一、P 阶段四个任务：全部交付并通过独立评审（含修复轮 + 限定范围复审）

| 计划任务 | `tasks.md` | 提交 | 独立评审 | 关键产出 |
|---|---|---|---|---|
| **Task 1** `input_json` | 5.3 前置（Q1-A） | `f732fea` → 修复 `fd2d6ff` | Spec ✅；1 Important（**恒真假绿**）→ 复审 **ADDRESSED** | `ai_task` 加一列载荷（`er.md` **v1.4** + DDL 模板 + **幂等 Alembic 迁移**（先查 `information_schema` 再 `ADD COLUMN`）+ 三源比对 + README/PDD **4 处同步**） |
| **Task 2** 脱敏前置 | **5.1** | `9d02091` → 修复 `472bb76` | Spec ✅；1 **Critical** + 2 Important（**两条恒真假绿**）→ 复审**六条全 ADDRESSED** | `service/desensitize.py`（9 行 → 369 行 fail-closed；**三 Protocol**（源/检测器/池）+ 确定性实现；**14 个变异体常驻**判据） |
| **Task 4** 有效期/类目比对 | **5.4** | `45c835e` | Spec ✅ / 质量 **Approved**（0 Critical、0 Important、4 Minor） | `service/ocr_match.py`（1 行 → 211 行纯函数；五档规则 + **行为判据**（60 天⇒EXPIRING / 10 天⇒VALID）+ Q2-A 诚实降级） |
| **Task 3** OCR 处理器 + 接线 | **5.3** | `cc6eb74` → 修复 `0a0d8f3` | Spec ❌ / 6 Important → 修复 → 复审**五条全 ADDRESSED**、无新阻断项 | `service/ocr_service.py`（1 行 → 426+ 行真处理器）+ `main.py` 组合根接线（`cpu_pool()` + `select_providers` + `handlers={"OCR": …}`） |

## 二、逐条对照 `tasks.md` 的验收句（**满足 / 部分满足 + 缺口**）

### 5.1 图像脱敏前置阶段
| 验收句 | 结论 | 依据 |
|---|---|---|
| 正常脱敏用例通过 | ✅ | 真 PNG + 声明区域 ⇒ 不透明遮盖（区域外逐像素未变）+ **元数据剥净**；`tests/unit/test_desensitize.py` |
| 脱敏超时拒绝用例通过 | ✅ | 修复轮 F5 补上：`asyncio.wait_for(..., desensitize_timeout_s)` ⇒ `ChannelFailureError(reason="desensitize-timeout")` = **`4003`** |
| 「脱敏失败时 Provider 未被调用」断言通过 | ✅ | 同一 spy 注入**真处理器**：`calls == []` 且码 `4003`（复审者用内存变异独立复现必红） |
| （如实登记的边界，**不是缺口但 MUST 知道**） | — | **真实人脸/车牌检测器与真实 OSS 源不在 M1**（无依赖、无配置）⇒ M1 的 dev/prod **真实提交会在取图一步 `4003`**；已加启动 **WARNING**（R27）使运维一眼可见 |

### 5.3 字段提取与结构化结果
| 验收句 | 结论 | 依据 |
|---|---|---|
| Mock 样本下三类证照（营业执照/许可证/检测报告）字段提取通过 | ✅ | 用例**现读 Mock 的字段名产出**（用例内 `"有效期至"` 零字面量），三类 + 未识别类型兜底 |
| 输出值已脱敏 | ✅ | Mock 的 `_masked_value` 子串掩码；处理器不反脱敏、不落原值 |
| 契约一致性（`fields[]` 的 `fieldName`/`value`/`confidence`） | ✅ 守 R3 | **无置信度字段被剔除**；**全部缺失 ⇒ `4003`**（通道结果不合契约） |
| （与 5.5 的分界）**空字段集** | ✅ 守 R22 | **`SUCCEEDED` + `needsManualReview=true` + 提示重传**（"图像不可辨识 ⇒ 转人工"），**MUST NOT** 判 `4003`——R3/R22 **三分支已在实现里显式互斥**（复审逐格论证） |

### 5.4 有效期与经营类目比对
| 验收句 | 结论 | 依据 |
|---|---|---|
| 有效期内 / 临期 / 已过期 | ✅ | 半开区间逐边界参数化（`today+30==到期日 ⇒ VALID`、少一天 ⇒ `EXPIRING`、`expiring_days=0` 退化档、负阈值过期优先） |
| 无有效期字段 | ✅ | ⇒ `UNKNOWN` + 提示 |
| **类目不符** | ⚠️ **部分满足（按 Q2-A 裁定诚实降级）** | 契约 `OcrRequest` **没有**申报类目入参 ⇒ M1 `categoryMatch` **恒 `false`** + 恒追加提示 + 转人工；**已在 `tasks.md` 5.4 下登记口径并把真比对缓期到 M2**——所以 M1 的"类目不符"= **恒降级**，不是"比对后判定不匹配" |

## 三、门禁（原始输出见 `evidence/`；**集成段待补**）

| 项 | 结果 |
|---|---|
| **默认段** `pytest -o addopts="" -m "not integration"` | **1435 passed / 13 skipped / 64 deselected**（本组开工基线 1325/13/58 ⇒ **+110 passed**、+6 deselected） |
| **集成段** `pytest -o addopts="" -m integration` | ✅ **64 passed / 0 failed / 0 skipped, 1448 deselected in 48.70s**（基线 62 ⇒ 净增 2 条：R27 的两条）。**控制者亲跑，2026-09-21**；依赖由用户启动（MySQL 服务 `Running`、Redis `PING -> True`）。原文：`evidence/p-phase-integration-FINAL.txt`。此前 goal round 16/17/18 连续三轮跑不了（MySQL `Stopped` 需提权 + `wsl` 被沙箱 `E_ACCESSDENIED` 拒绝），当时**如实登记为"未验证"而不是通过** |
| `ruff check .` | All checks passed |
| `mypy --strict src` | Success：62 source files |
| `lint-imports` | **4 kept, 0 broken**（契约 2 的 `provider.base` 放行边在 Task 3 首次真的被用上） |
| 覆盖率 | 待 Task 9 收口时统一跑（`fail_under = 80`） |

## 四、本阶段最有价值的部分：**抓出的假绿与判据缺陷**

| 形态 | 次数 | 处置 |
|---|---|---|
| **"恒真假绿"**（自证的断言对象是**测试自己写的代码** ⇒ 永不失败） | **3 条**（Task 1 的 1 Important、Task 2 的 1 Critical + 1 Important、Task 3 的 F4） | 统一修法：**判据抽成唯一一份函数 + 变异打在真源码（内存编译）+ 阳性对照**，退化变异**固化成常驻测试** |
| **控制者写的表面特征判据**（`"90" not in source`、`"date.today" not in source`） | 2 条 | 被实现者**实测证伪**（注释假红 / 别名漏判）并换成**行为判据 / AST 判据** |
| **两个裁定在同一点重叠 ⇒ 分支不可达** | 1 条（R3 × R22） | **实现者自查**抓出：三条分支改为两两互斥，各配变异体 |
| **任务级超时掩盖通道失败码** | 1 条（F1/R26） | 新增 `ocr_task_timeout_s=90s` + **从护栏常量现算**预算的判据（"借来的值"→"有出处的约束"） |
| **池归属无真判据** | 1 条（F4） | 改为断言**执行期线程名**命中 `CPU_THREAD_PREFIX`；复审独立复现：改回默认池 ⇒ **`1 failed`** |

## 五、**需要你决定 / 知晓的**

1. **Q3 → 用户 2026-09-21 裁定 = A（不改契约）**：血缘只落 `ai_task.model_meta`、按任务号**从库查回**；
   5.7 的「随任务返回」记为**部分满足**并已登记进 `openspec/changes/implement-aicore-service/tasks.md` 的 5.7 下方
   （落点：`14.4` 文档口径同步，或 M2 契约演进时按「`openapi.yaml` 为接口唯一可手改源」给 `OcrResult` 增补可选 `modelMeta`——**先改契约再改代码**）。
2. **依赖与集成段 → 已完成**：用户启动 MySQL（服务 `Running`）与 Redis（`PING -> True`）后，
   **控制者亲跑 `-m integration` = 64 passed / 0 failed / 0 skipped**（原文 `evidence/p-phase-integration-FINAL.txt`）。
3. **缓期 Minor 累计 17 条**（Task 1 六条、Task 2 四条、Task 3 三条、Task 4 四条），交**最终整支评审**分诊。
4. **T 阶段（G）范围**：Task 5（5.2 契约收口）→ Task 6（5.5 降级三形态）→ Task 7（5.6 结果回执）→ Task 8（5.7 血缘）→ Task 9（5.8 AC-M1.11 + 本组收口：勾选 `tasks.md` 5.1~5.8、`deploy/Dockerfile` 缺口落点、覆盖率、离线取证）。
5. **本阶段如实未做**：中间进度回写（终态写回由执行器承担）、真实 CV/OSS 接入、`ensure_month_tables` 的运行期接线（归后续组，台账已登记）。

**检查点已关闭（2026-09-21）**：用户裁定 **① 进 G；② Q3 = A；③ 依赖已启动** ⇒ 集成段已由控制者补跑（**64 passed**）。
本文件自此作为 P 阶段的**完结记录**；G 阶段的工单已生成（`task-5-brief.md` ~ `task-9-brief.md`），从 **Task 5（5.2 契约收口）** 开工。
