# D5 设计图集 AC-5.4 自检输出留档

- 日期：2026-12-24
- 任务：Design Atlas 收口验收（AC-5.4 要求留存 `self_check.py` 与 `verify_geometry.py` 的实跑输出）
- 环境：Windows；Python 3.12.10；Node v24.8.0
- 范围：11 张 D5 设计图 × 2 份（`docs/diagrams/` 源文件 + `成果/08-设计图集/` 副本）= 22 个 HTML 文件；每个文件跑到两个脚本 = 44 次运行
- 命令（逐文件，cwd = 仓库根目录）：

```powershell
python .agents/skills/diagram-design/scripts/self_check.py <file>
python .agents/skills/diagram-design/scripts/verify_geometry.py <file>
```

## 结论汇总

- `self_check.py`：22 / 22 个文件 `exit=0`，输出均为 `OK <文件>`。
- `verify_geometry.py`：22 / 22 个文件 `exit=0`，输出均为 `Summary: 1 file(s) checked, 0 finding(s).`。
- `exit≠0` 的文件：**0 个**。`findings>0` 的文件：**0 个**。
- 44 次运行的 stderr 均为空。

## 逐图汇总（11 张图）

| # | 图 | 源文件：self_check exit / verify findings | 图集副本：self_check exit / verify findings |
|---|---|---|---|
| 1 | 用例图（`use-case.html`） | 0 / 0 | 0 / 0 |
| 2 | 领域模型类图（`class-domain.html`） | 0 / 0 | 0 / 0 |
| 3 | 登录鉴权时序图（`sequence-login.html`） | 0 / 0 | 0 / 0 |
| 4 | 下单支付时序图（`sequence-order-pay.html`） | 0 / 0 | 0 / 0 |
| 5 | 商户 / 证照审核时序图（`sequence-merchant-audit.html`） | 0 / 0 | 0 / 0 |
| 6 | AI 助手动作帧时序图（`sequence-assist.html`） | 0 / 0 | 0 / 0 |
| 7 | 订单状态机图（`state-order.html`） | 0 / 0 | 0 / 0 |
| 8 | 下单主流程活动图（`activity-order.html`） | 0 / 0 | 0 / 0 |
| 9 | cred 域 ER 数据模型图（`er-cred.html`） | 0 / 0 | 0 / 0 |
| 10 | 系统组件图（`components.html`） | 0 / 0 | 0 / 0 |
| 11 | UML 部署图（`deployment.html`） | 0 / 0 | 0 / 0 |

## 原始输出

### 用例图（`use-case.html`）

**源文件** `docs/diagrams/uml/use-case.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/use-case.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\use-case.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/use-case.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/use-case.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/use-case.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\use-case.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/use-case.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### 领域模型类图（`class-domain.html`）

**源文件** `docs/diagrams/uml/class-domain.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/class-domain.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\class-domain.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/class-domain.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/class-domain.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/class-domain.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\class-domain.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/class-domain.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### 登录鉴权时序图（`sequence-login.html`）

**源文件** `docs/diagrams/uml/sequence-login.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/sequence-login.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\sequence-login.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/sequence-login.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/sequence-login.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/sequence-login.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\sequence-login.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/sequence-login.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### 下单支付时序图（`sequence-order-pay.html`）

**源文件** `docs/diagrams/uml/sequence-order-pay.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/sequence-order-pay.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\sequence-order-pay.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/sequence-order-pay.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/sequence-order-pay.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/sequence-order-pay.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\sequence-order-pay.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/sequence-order-pay.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### 商户 / 证照审核时序图（`sequence-merchant-audit.html`）

**源文件** `docs/diagrams/uml/sequence-merchant-audit.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/sequence-merchant-audit.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\sequence-merchant-audit.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/sequence-merchant-audit.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/sequence-merchant-audit.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/sequence-merchant-audit.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\sequence-merchant-audit.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/sequence-merchant-audit.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### AI 助手动作帧时序图（`sequence-assist.html`）

**源文件** `docs/diagrams/uml/sequence-assist.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/sequence-assist.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\sequence-assist.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/sequence-assist.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/sequence-assist.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/sequence-assist.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\sequence-assist.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/sequence-assist.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### 订单状态机图（`state-order.html`）

**源文件** `docs/diagrams/uml/state-order.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/state-order.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\state-order.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/state-order.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/state-order.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/state-order.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\state-order.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/state-order.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### 下单主流程活动图（`activity-order.html`）

**源文件** `docs/diagrams/uml/activity-order.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/activity-order.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\activity-order.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/activity-order.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/activity-order.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/activity-order.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\activity-order.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/activity-order.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### cred 域 ER 数据模型图（`er-cred.html`）

**源文件** `docs/diagrams/uml/er-cred.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/uml/er-cred.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\uml\er-cred.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/uml/er-cred.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/er-cred.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/er-cred.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\er-cred.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/er-cred.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### 系统组件图（`components.html`）

**源文件** `docs/diagrams/architecture/components.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/architecture/components.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\architecture\components.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/architecture/components.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/components.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/components.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\components.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/components.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

### UML 部署图（`deployment.html`）

**源文件** `docs/diagrams/architecture/deployment.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/architecture/deployment.html
OK C:\soft\progrom\Livelihood-Platform\docs\diagrams\architecture\deployment.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/architecture/deployment.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

**图集副本** `成果/08-设计图集/deployment.html`

```text
$ python .agents/skills/diagram-design/scripts/self_check.py 成果/08-设计图集/deployment.html
OK C:\soft\progrom\Livelihood-Platform\成果\08-设计图集\deployment.html
[exit code: 0]

$ python .agents/skills/diagram-design/scripts/verify_geometry.py 成果/08-设计图集/deployment.html
Summary: 1 file(s) checked, 0 finding(s).
[exit code: 0] | findings: 0
```

## 说明

- 上表 `findings` 取自 `verify_geometry.py` 输出里的 `N finding(s)`；`self_check.py` 成功时只输出 `OK <文件>`，没有 findings 计数。
- 本次未使用 `--all`，逐文件执行并逐条记录退出码，便于定位单张图。
- 本次只读文件、只运行上述两个脚本与审计用脚本，未改动任何图文件。
- 本轮未运行 `build-diagram-atlas.mjs`；`成果/08-设计图集/` 的 11 份 HTML 与 `docs/diagrams/` 源文件 SHA256 一致（见 `VERIFY.md` AC-5.2 证据）。
