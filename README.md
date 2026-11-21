# minsheng · 民生甄选（面试展示版）

九服务 monorepo：消费端（小程序）+ 经营/监管端（PC）+ 统一网关。

## 三条命令

```bash
pnpm install --frozen-lockfile   # 首次若 lockfile 失配，去掉 --frozen-lockfile
pnpm test                        # 前端单测
mvn -q verify                    # Java 侧（内嵌 MariaDB，无需先装库）
```

## 目录

| 目录 | 职责 |
|---|---|
| `apps/pc` | 经营端 + 监管端后台（React 18 + Vite 5 + TS） |
| `apps/miniprogram` | 消费端（uni-app / Vue 3） |
| `services/` | 9 个可部署进程：gateway / acc / cred / prod / trade / delivery / profile / aicore / assist（`_common` 为库） |
| `packages/` | 前端共享：shared / api-client / ui |
| `docs/` | 架构 / 接口 / 设计 / 规范 / ADR / 契约 / 需求（入口见 `docs/README.md`） |
| `infra/` | compose、Dockerfile、DDL（待建） |
| `openspec/` | 规格（config + 6 specs + 2 changes） |

## 当前状态

- 已迁移：gateway / acc / cred / aicore / assist / _common；根 `pom.xml` 已登记 8 个模块。
- 已建骨架：`prod` / `trade` / `delivery` / `profile`（`pom.xml` + 启动类 + `/health`，端口 8086/8087/8084/8088）；业务在 P2 按契约落地。
- 文档入口：[docs/README.md](docs/README.md)；台账：[docs/90-文件清单.md](docs/90-文件清单.md)。