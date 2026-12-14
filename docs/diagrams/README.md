# 图形产物清单

> 本目录存放所有「用图形表达」的产物（单文件 HTML）。**出图口径见 [`docs/standards/15-图形化表达与出图约定.md`](../standards/15-图形化表达与出图约定.md)**：选哪个技能、放哪里、怎么自检、什么不该画，一律以那份文件为准。
>
> 新增任何图，必须在同一提交里更新本文件的登记表，**「事实出处」列不许留空**。

## 目录结构

```
docs/diagrams/
├── README.md          # 本文件
├── architecture/      # 现状类：结构 / 部署 / 依赖 / 状态机
└── review/            # 评审类：方案对比、diff 评审（带日期前缀）
```

## 登记表

| 文件 | 画的什么 | 生成工具 | 事实出处 | 最近核对 |
|---|---|---|---|---|
| `architecture/gateway-filter-chain.html` | 网关过滤器链的固定顺序（-20 净化 → 0 鉴权 → 5 内部守卫 → 10 限流 → 100 超时 → 路由转发）、每级短路的错误码，以及鉴权/限流对 Redis 的 fail-closed 依赖 | diagram-design 2.6.0 | `services/gateway/docs/tech.md` §2.3 过滤器链、§2.4 8 条路由、§8.2/§8.3 | 2026-12-14 |

## 自检命令

```powershell
python .agents/skills/diagram-design/scripts/self_check.py docs/diagrams/architecture/<name>.html
python .agents/skills/diagram-design/scripts/verify_geometry.py docs/diagrams/architecture/<name>.html
node .agents/skills/visual-explainer/kit/render.mjs docs/diagrams/review/<name>.src.html --open
```

## 导出（手动触发，不要顺手生成）

```powershell
python .agents/skills/diagram-design/scripts/export_png.py docs/diagrams/architecture/<name>.html <name>.png 2
python .agents/skills/diagram-design/scripts/export_svg.py docs/diagrams/architecture/<name>.html <name>.svg
python .agents/skills/diagram-design/scripts/export_pdf.py docs/diagrams/architecture/<name>.html <name>.pdf
```

> 依赖 Playwright Chromium（已装于 `%LOCALAPPDATA%\ms-playwright`）与 `playwright-core`（已装于 `.agents/skills/visual-explainer/node_modules/`）。环境前提与实测数据见 [15 号规范 §6.2](../standards/15-图形化表达与出图约定.md)。
