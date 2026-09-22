# Task 1 · 修复轮 1 限定范围复审：`ab3d736..fd2d6ff`

> 复审者：限定范围复审（第 5 组 Task 1 修复轮 1） · 日期：2026-09-20
> 区间：`ab3d736..fd2d6ff`（修复提交 `fd2d6ff`，父提交 `ab3d736`；控制者在 `f732fea` 与修复之间夹的两个纯文档提交不计入）
> 只读声明：本复审**未改任何被评审文件**、未派子代理、未提交。所有变异都在内存里做，未向仓库写任何文件
> （`git status --porcelain` 在本轮操作前后均为空；本轮唯一写入是本文件）。
> 未重跑整套测试。

## 0. 区间与范围核对

`git diff --name-status ab3d736..fd2d6ff` → 只有 `M services/aicore/tests/api/test_task_poll.py`
（151 insertions / 38 deletions），与评审包 `review-ab3d736..fd2d6ff.md:9-10` 的 stat 逐字一致。

副作用核对：控制者其后把台账入库为 `15c316f`，HEAD 已不是 `fd2d6ff`；
`git diff fd2d6ff -- services/aicore/tests/api/test_task_poll.py` 为空 ⇒ 被评审文件与 `fd2d6ff` 逐字一致。

---

## 1. 裁决：发现 I-1 → **ADDRESSED**

被审发现（逐字）：`tests/api/test_task_poll.py:533-559`（`test_snapshot_whitelist_guard_discriminates`）
是恒真假绿——变异体是 `make_dataclass` 凭空造的类、真判据被逐字重抄进该用例、
`assert mutant_whitelist == whitelist` **必然抛** ⇒ 该用例**永远不会失败**。

**判断依据（修复后位置）**：

| 环节 | 位置 | 事实 |
|---|---|---|
| 变异打在真源码上 | `test_task_poll.py:599-627` `_mutant_query_module()` | 读 `PROJECT_ROOT/src/aicore/service/task/query.py` 原文（`:611-612`），文本替换后 `compile` + `exec`（`:621-624`），**文件从不被写** |
| 锚点是真类体 | `:577-596` `_mutation_anchor_and_replacement()` | 在 `TaskSnapshot` 类体 `finished_at: datetime | None` 前插 `input_json: dict[str, Any] | None`（`:592-596`），并有 `count == 1` 自检（`:614-618`），锚点漂了会显式红 |
| 判据是同一份函数对象 | `:495-516` `_assert_snapshot_whitelist`；主判据 `:543`、`:570` 调用它；自证 `:668`、`:672` 调用**同一个模块级函数** | 反汇编 `test_snapshot_whitelist_guard_discriminates.__code__`：有 `LOAD_GLOBAL _assert_snapshot_whitelist`，且 `co_consts` 里**没有**白名单字面量（`"task_id"`）也**没有**判据的完整报错文案 ⇒ 自证里没有抄件 |
| 阳性对照 | `:667-668` | 未变异的真 `TaskSnapshot` 喂同一份判据，MUST NOT 抛（探针实测：不抛） |
| 变异前提自检 | `:659-665` | 变异字段集合差集必须恰好 `{"input_json"}`，否则用例红在「变异没有生效」 |
| 契约层守备未丢 | `:519-570` | openapi `properties`、`TaskResult.model_fields`、`not hasattr(snapshot, "input_json")` 全在 |

**本轮亲跑的三次判别力实测**（命令：`.\.venv\Scripts\python.exe -m pytest tests/api/test_task_poll.py -k snapshot_whitelist -o addopts="" -q -p no:cacheprovider -p dsh_mutcheck`，插件在临时目录、只改内存属性）：

```
[A] 基线（无变异）                                   → 2 passed, 13 deselected
[B] 把 _assert_snapshot_whitelist 换成 no-op         → FAILED ...:671 Failed: DID NOT RAISE AssertionError
                                                       （1 failed, 1 passed）
[C] 锚点还原成初版（snapshot_of 构造实参）            → FAILED ...:660 AssertionError: 变异没有生效（变异体的字段集合与生产相同…）
                                                       （1 failed, 1 passed）
```

[B] 证明该用例**依赖判据真有判别力**（判据一旦变成恒真，用例立刻红）；[C] 证明它**依赖变异真落在判据读的那一处**。
两条合起来排除"自证自己"的恒绿形态。**⇒ ADDRESSED。**

**只读探针**（`dsh_probe_task1.py`，临时目录）复核：

```
anchor repr      : '    finished_at: datetime | None\n'
anchor count     : 1
mutant __file__  : ...\src\aicore\service\task\query.py      （真源码路径）
mut.TaskSnapshot is prod TaskSnapshot : False
prod fields      : ['task_id','task_type','status','progress','error_code','created_at','finished_at']
mutant fields    : [...,'created_at','input_json','finished_at']
sys.modules leaked: False                                     （临时条目已撤）
criterion on fake class : raised -> 快照字段集合变了（输出白名单 MUST 逐字可审）：('a',)
positive control on real TaskSnapshot : passed (no raise)
```

即：变异体是**真 `query.py` 编译出来的类**（多了 `input_json`，且顺序也变），不是 `make_dataclass` 替身；
判据是通用函数（对任意传入类生效），在真类上不抛、在变异类上必抛。

---

## 2. 修复 diff 内的**新**破坏

**Critical：无。Important：无。** Minor：1 条（见下）。

### 新破坏 M-1（Minor）：自证用例的 docstring 与实际变异锚点矛盾

- 位置：`services/aicore/tests/api/test_task_poll.py:635-636`
  （新写的 docstring："改的是**真源码**：在 `service/task/query.py::snapshot_of` 的构造里插一行
  `input_json=task.input_json,`（"谁顺手把新列加进白名单"这个真实会犯的错）"）
- 依据：同一 diff 内的 `:592-596` 与 `:580-586` 明确写的是**类体字段**锚点，并且 `:583-585` 还专门记了
  "第一版锚点插在 `snapshot_of` 的构造实参上——那**打不到判据**"。实测锚点 = `"    finished_at: datetime | None\n"`（count==1）。
- 影响：纯文档不一致，**不影响判别力**（[C] 实测：真按该 docstring 描述去插构造实参，用例会红在"变异没有生效"）。
  但同一文件里 `:635-636` 与 `:580-586` 给出两个互斥的变异点描述，是后人重踩的入口。
- 建议（不属本轮结论）：把 `:635-636` 改成类体插入那半句。

---

## 3. 必须查实的四点

### ① 主判据的强度有没有被削弱 → **没有削弱（等强度或更强）**

抽取前后逐条对齐（改前 `git show ab3d736:...test_task_poll.py:490-530` → 改后 `:543-570`）：

| # | 改前（`ab3d736`） | 改后（`fd2d6ff`） | 判定 |
|---|---|---|---|
| 1 | `:491-499` `whitelist == ("task_id",…,"finished_at")` | 判据本体 `:510-512` `fields == SNAPSHOT_WHITELIST`（`:484-492` 七个名字、同一顺序） | 保留，逐字等价 |
| 2 | `:500-503` `"input_json" not in whitelist` | 判据本体 `:513-516` | 保留 |
| 3 | `:506-509` openapi `properties` 无 `input_json` | `:546-549` | **逐字保留** |
| 4 | `:510-512` `TaskResult.model_fields` 无 `input_json` | `:550-552` | **逐字保留** |
| 5 | `:525-527` `not hasattr(snapshot,"input_json")` | `:565-567` | **逐字保留** |
| 6 | `:528-530` `whitelist == fields(type(snapshot))` | `:569` **新增** `type(snapshot) is TaskSnapshot` + `:570` `_assert_snapshot_whitelist(type(snapshot))` | **更强**（先钉类型同一性，再判字段集合） |
| 附 | 无 | `:553-563` 带 `input_json` 的真实体造快照，未减 | 保留 |

⇒ **一条未减**；第 6 条由"字段集合相等"升级为"类型同一 + 字段集合相等"。
（改后 `whitelist` 局部变量不再存在，全文件无残留引用：`grep whitelist tests` 只命中新常量/新判据/本用例名。）

### ② 变异打在真源码上还是又造了一个类 → **真源码**

`_mutant_query_module()`（`:599-627`）读 `src/aicore/service/task/query.py`，仅做一处文本插入后内存编译；
探针实测 `mutant.__file__` = 该真文件路径、`mutant.TaskSnapshot is not TaskSnapshot`、
字段集合 = 生产 + `input_json`。**不是** `make_dataclass`（该 API 在本 diff 中被删，`:260-263` 是删除行）。

### ③ 判据是"同一份"还是又抄了一遍 → **同一份函数对象，且有阳性对照**

主判据 `:543`/`:570` 与自证 `:668`/`:672` 都是模块级 `_assert_snapshot_whitelist`（`:495`）的 `LOAD_GLOBAL` 调用；
自证 `co_consts` 中无白名单字面量、无判据文案 ⇒ 无抄件。阳性对照在 `:667-668`（实跑不抛）。
这是严格照抄仓库判例的做法（`tests/api/test_confidence_grading.py:149-157` 的
`_assert_snapshot_is_frozen` 同型；`tests/api/test_deps.py:155-160`「判据必须经过被测的那一环」）。

### ④ 报告 §4 的更正是否属实 → **属实（两句话都核对上了）**

被核对象 `tests/api/test_ocr_submit.py` 在 `f732fea..fd2d6ff` 无改动（`git diff` 为空，已复核），故现在读到的就是当时那一版：

- 第一句「真正抓住 scene 值传错的是 `test_submitted_payload_is_persisted_so_the_handler_can_read_it`」**成立**：
  该用例 `:444-493`，`:472` 送 `scene="MERCHANT_ONBOARDING"`，`:485-489` 对
  `row["input_json"]` 做**整字典逐字断言**（三键 + 值）。变异体落 `SUPERVISOR_REVIEW` ⇒ 这条必红在载荷值上。
- 第二句「`test_scene_is_validated_and_persisted_inside_the_payload` 也红但红在 `assert 202 == 400` 的副作用上」**成立**：
  该用例 `:402-441`，`:425-426` 发的就是 `SUPERVISOR_REVIEW`（故变异体满足 `:432` 的值断言），
  而 `:436-437` 送 `BOGUS_SCENE` 期待 `400`——变异把枚举校验一并废掉后返回 202 ⇒ 红在 `assert rejected.status_code == 400`，
  与"值传错"无关。即"红的是副作用、不是值"这一区分是准确的。

（说明：§4 的 A/C/D/E 四条属 `f732fea` 那轮判据，不在本区间内，本轮不重新裁决。）

---

## 4. 范围外观察（**不计入本轮结论**，供控制者入台账）

1. **字面口径**：发现原文写「主判据（原 `:469-530`）本身是好的，**MUST NOT 动它**」，而本修复确实改动了该用例的函数体
   （把两句断言抽成 `:495` 的判据本体，`:543` 改为调用）。按"不得削弱"的实质口径**没有违规**（①已逐条核对），
   但若控制者要按字面执行"不动该用例"，这就是一处需要认可的偏离。判据"同一份"（③）与"不动主判据"在字符串上天然冲突，
   建议台账把口径改成"判据强度不得减"。
2. `_assert_snapshot_whitelist` 现在是**未加下划线外可见**的模块级函数 + 模块级常量 `SNAPSHOT_WHITELIST`（`:484-495`）：
   别的测试模块若 `from tests.api.test_task_poll import SNAPSHOT_WHITELIST` 会形成软耦合（当前无引用，`grep` 已确认）。
3. 自证用例现在会在**测试期 exec 生产模块源码**（`:621-624`）。与仓库既有的
   `_mutant_submit_module` / `_mutant_confidence_module` 同型（`grep "def _mutant_"` 共 7 处），属既有取向；
   代价是 `query.py` 将来若加模块级副作用，这条用例会先红。
4. 报告 §8.2/§8.3 里的探针原始输出我**无法复核**（探针文件已删、且探针本身不是本区间产物）。
   本轮的替代证据是我自己的 [A]/[B]/[C] 三次实跑（§1），结论一致。

---

## 5. 本轮跑过的命令与产物（可复跑）

```
# 区间/一致性
git diff --name-status ab3d736..fd2d6ff                 # 只有 M tests/api/test_task_poll.py
git diff f732fea fd2d6ff -- services/aicore/tests/api/test_ocr_submit.py   # 空（④的核对前提）
git diff fd2d6ff -- services/aicore/tests/api/test_task_poll.py            # 空（评审内容=HEAD）

# 判别力（只读，插件与探针在 %TEMP%）
$env:PYTHONUTF8='1'
python -m pytest tests/api/test_task_poll.py -k snapshot_whitelist -o addopts="" -q -p no:cacheprovider -p dsh_mutcheck   # 2 passed
DSH_MUTCHECK=noop_criterion  … 同上                                                                                      # 1 failed（:671 DID NOT RAISE）
DSH_MUTCHECK=wrong_anchor    … 同上                                                                                      # 1 failed（:660 变异没有生效）
python dsh_probe_task1.py                                                                                                # 见 §1 探针输出
```

**结论汇总**：发现 I-1 **ADDRESSED**；修复 diff 内**无 Critical / 无 Important 新破坏**（1 条 Minor 文案不一致，M-1）。
