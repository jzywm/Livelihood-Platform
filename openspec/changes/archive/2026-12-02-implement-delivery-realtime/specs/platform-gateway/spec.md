# 平台网关能力规范（本变更的 delta）

## MODIFIED Requirements

### Requirement: 统一路由与双语言转发
网关 SHALL 作为四端客户端的唯一入口，把 `api.example.com/api/v1/{svc}/...` 路由到对应领域服务。已实现并接入网关的服务（ACC、CRED、ASSIST、AICORE、PROD、TRADE、PROFILE、DELIVERY）MUST 各有独立路由条目；`/assist/*` 与 `/aicore/*` MUST 转发到 Python 服务，其余 MUST 转发到 Java 服务。已实现服务的路由条目 MUST 标注为就绪（`ready: true`）；任一服务的交付面由骨架变为已实现时，其 `ready` 位 MUST 在该次改动内翻为 `true`，并同批更新运维接口与路由清单的既有断言。已被裁剪的服务 MUST NOT 保留路由，命中即返回 `404 + 3006`，请求 MUST NOT 到达任何服务实例。服务端间接口（x-external-interfaces）MUST NOT 经网关对外暴露。

#### Scenario: 业务请求路由到领域服务
- **WHEN** 客户端向 `/api/v1/{svc}/...` 发送请求
- **THEN** 网关匹配路由并转发到目标服务实例，响应经网关返回

#### Scenario: AI 路径路由到 Python 服务
- **WHEN** 客户端向 `/assist/*` 或 `/aicore/*` 发送请求
- **THEN** 网关先鉴权与限流，再转发到 Python 服务；客户端绝不直连 Python 服务

#### Scenario: 内部接口不可从外部到达
- **WHEN** 请求指向服务端间接口（x-external-interfaces）
- **THEN** 网关返回 `404 + 3006`，该请求无法从公网入口到达内部接口

#### Scenario: 未接入的服务前缀被拒绝
- **WHEN** 客户端向已被裁剪、不再接入网关的服务前缀（如 `/api/v1/civic/**`）发送请求
- **THEN** 网关返回 `404 + 3006`，且运维接口的路由清单中不出现该条目

#### Scenario: 骨架服务不视为就绪
- **WHEN** 客户端请求仍只有骨架代码的业务服务（本仓当前已无此类服务；DELIVERY 曾属此类，本变更后其就绪位已翻为 `true`）
- **THEN** 该请求可被转发，但其结果 MUST 记为「服务未就绪」，不得记为联调通过

#### Scenario: 交付面落地后服务视为就绪
- **WHEN** 客户端请求 DELIVERY 已落地的业务接口，如 `GET /api/v1/delivery/orders/{orderId}/track`
- **THEN** 该路由条目的就绪标记为真（`ready: true`），`GET /gateway/routes` 中的 `delivery` 条目反映该就绪位，且其结果可以记为联调通过

#### Scenario: 交易服务就绪后路由可用
- **WHEN** 客户端携带有效 JWT 向 `GET /api/v1/trade/orders` 发送请求
- **THEN** 网关转发到 TRADE 的 `/trade/orders`，且 `GET /gateway/routes` 中该条目的就绪标记为真