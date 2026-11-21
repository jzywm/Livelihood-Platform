# ASSIST 部署与生产化口径（M1）

> 版本：v1.0 · 2026-11-10
> 依据：`er.md` §5.5（Redis/Nacos）、§5.6（审计）、design G2/G8/G9/G13/G15；2026-11-10 拍板：**WORM 保留 180 天**、**Nacos group = `ASSIST_GROUP`**、**生产 Redis 独立实例**、**RabbitMQ 单节点（无集群）**。

## 1. 拓扑与介质

| 组件 | 生产口径 | 本地 Docker（已验证） |
|---|---|---|
| Redis | **独立实例**（不与主站共用），AOF 持久化，独立持久卷 | `redis:7-alpine` `127.0.0.1:6379` |
| RabbitMQ | **单节点**，vhost `/assist`，用户 `assist_svc`，队列 `assist.task` / `assist.task.dlq` | `rabbitmq:3-management-alpine` `127.0.0.1:5672` |
| Nacos | 命名空间 `assist`、group **`ASSIST_GROUP`**、开鉴权、内网/TLS | `nacos/nacos-server:v2.3.2` `127.0.0.1:8848`，auth 关 |
| 审计 WORM | 应用写 append-only 文件 → 日志 agent → **OSS Object Lock**（主选）/专用审计服务（备选），**保留 180 天** | `ASSIST_AUDIT_LOG_PATH` 指向本地可写路径 |

## 2. 关键环境变量

```dotenv
ASSIST_ENV=prod
ASSIST_REDIS_URL=redis://:<password>@assist-redis.internal:6379/0
ASSIST_NACOS_ENABLED=true
ASSIST_NACOS_SERVER=nacos.internal:8848
ASSIST_NACOS_NAMESPACE=assist
ASSIST_NACOS_GROUP=ASSIST_GROUP
ASSIST_NACOS_INTERVAL_SECONDS=15
ASSIST_RABBITMQ_URL=amqps://assist_svc:<kms-secret>@rabbit.internal:5671/assist
ASSIST_AUDIT_LOG_PATH=/var/log/assist/audit.jsonl
ASSIST_INTERNAL_TOKEN=<kms-secret>
```

- 密钥只从 KMS/环境变量注入，**不入库、不入日志、不写 Nacos**；
- `assist.run` 是生产入口：`python -m assist.run`，uvicorn 以 `log_config=None` 启动，避免双份日志；
- `start_background()` 启动 Nacos 监听、RabbitMQ 消费、日聚合调度；未配置 `ASSIST_RABBITMQ_URL` 时不启动消费者。

## 3. RabbitMQ（单节点，无集群）

```bash
rabbitmqctl add_vhost /assist
rabbitmqctl add_user assist_svc '<from KMS>'
rabbitmqctl set_permissions -p /assist assist_svc \
  '^(assist\.task|assist\.task\.dlq)$' \
  '^(assist\.task|assist\.task\.dlq)$' \
  '^(assist\.task|assist\.task\.dlq)$'
```

- 生产用 `amqps://`（5671）+ 服务端证书；禁用 `guest` 与明文 5672；
- 队列 durable、消息 persistent；DLQ 独立队列并配告警；
- 消费 prefetch=10；重试由 `assist.task` 消息的 `attempts` 字段推进，第 6 次失败进 DLQ；
- 评价回流：`FeedbackService.on_submit` 投递 `feedback_reflux`，消费者只写审计事件（知识库写入接口待运营提供）。

## 4. Nacos

- 开启鉴权（`NACOS_AUTH_ENABLE=true`），服务账号仅可读 `assist` 命名空间；
- group **`ASSIST_GROUP`**，dataId 为五族键：`assist.route.whitelist` / `assist.quick-actions` / `assist.faq.rules` / `assist.recommend.weights` / `assist.switches`；
- 内容为该族 JSON 值；变更由 CI/运营发布，服务端 15s 轮询并留痕 old/new；
- 配置缺失/坏 JSON 时保留上一版（首次启动回退内置基线）。

## 5. 审计 WORM（180 天）

```
应用 → ASSIST_AUDIT_LOG_PATH=/var/log/assist/audit.jsonl（持久卷、append-only）
     → 日志 agent（fluent-bit / sidecar）按日切对象
     → OSS Object Lock 合规桶（WORM，对象级保留 180 天）
```

- 审计事件字段：`ts / level / event / traceId / channel=audit` + 业务定位字段；**不含对话正文**；
- 保留期 **180 天**（2026-11-10 拍板）；对象锁开启后不可覆盖/删除，到期由生命周期策略处理；
- 写失败必须告警（建议后续把 audit sink 可写性纳入 `/assist/health` 的 degraded 判定）；
- 备选：已有专用日志审计服务时，将 agent 的 sink 换成该服务，应用侧只认 `ASSIST_AUDIT_LOG_PATH`，不改代码。

## 6. Redis（独立实例）

- 独立于主站，开启 AOF（`appendonly yes`），挂持久卷；
- key 前缀：`sess:{session_id}`（30min）、`sess:account:{account_id}`（30min）、`ratelimit:tb:{account}`（令牌桶）、`metrics:*`（30 天）、`fb:*`（30 天）；
- 会话/限流/指标共用一个实例时按前缀隔离；生产更稳可按业务再拆实例，代码只认 `ASSIST_REDIS_URL`。

## 7. 本地 Docker 参考（仅开发）

```bash
docker network create assist-net
docker run -d --name assist-redis --network assist-net -p 6379:6379 \
  -v assist-redis:/data redis:7-alpine redis-server --appendonly yes
docker run -d --name assist-rabbitmq --network assist-net -p 5672:5672 -p 15672:15672 \
  -e RABBITMQ_DEFAULT_USER=assist -e RABBITMQ_DEFAULT_PASS=assist \
  -v assist-rabbitmq:/var/lib/rabbitmq rabbitmq:3-management-alpine
docker run -d --name assist-nacos --network assist-net -p 8848:8848 -p 9848:9848 \
  -e MODE=standalone -e NACOS_AUTH_ENABLE=false \
  -v assist-nacos:/home/nacos/data nacos/nacos-server:v2.3.2
```

> 本地 `assist/assist` 仅为开发凭据，上线前必须轮换；本地容器未挂卷时数据随容器删除。

## 8. 就绪与验收

```bash
docker ps --format '{{.Names}} {{.Status}} {{.Ports}}'
redis-cli -h 127.0.0.1 ping
curl -s http://127.0.0.1:8848/nacos/v1/console/health/readiness
curl -s http://127.0.0.1:8000/assist/health
```

- `GET /assist/health` 返回 `code=0` 且 `data.status=ok`（Redis/Nacos 不可用时为 `degraded`）；
- 审计文件抽样：每行 JSON、无对话正文、`channel=audit`；
- 跨实例 `DELETE /assist/session` 返回 `CLEARED`；
- `openspec validate implement-assist-service --strict` 通过。

## 9. 待补充

- OSS Object Lock 的具体 bucket / 地域 / 生命周期策略（由云账号 owner 提供）；
- RabbitMQ 生产证书与 KMS 密钥路径；
- 内容安全外部通道厂商与接口地址（当前仅本地词库）。
