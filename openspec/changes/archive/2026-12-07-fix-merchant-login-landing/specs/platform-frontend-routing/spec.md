# Spec Delta

## MODIFIED Requirements

### Requirement: 登录按主角色落地，落地路由由角色到路由的单一映射决定

登录落地 MUST 使用「角色 → 落地路由」的单一映射，MUST 覆盖全部角色取值，MUST NOT 使用「角色 → 前缀」的映射反推落地页。主角色 MUST 由服务端随当前用户信息回传，前端 MUST NOT 依据角色集合的返回顺序自行挑选。落地路由 MUST 指向 PC 端已交付的页面，MUST NOT 指向零页面的端。

映射取值 MUST 为：`CONSUMER` / `OPERATOR` / `WORKER` → `/`；`MERCHANT` / `SUPPLIER` → `/workspace`；`REGULATOR` → `/supervise`。六条取值 MUST 各有场景覆盖，MUST NOT 只覆盖其中一种。

登录前被守卫写入的「来路」只在本角色可进入该来路时胜出；来路落在本角色无权进入的命名空间时 MUST 以角色落地路由为准，MUST NOT 把用户带回别人的首页。

#### Scenario: 消费端角色落地为首页

- **WHEN** 主角色为消费端用户
- **THEN** 落地路由为 `/`

#### Scenario: 角色集合无序时不自行挑选主角色

- **WHEN** 服务端未回传主角色而只回传角色集合
- **THEN** 不得按集合顺序猜测落地页，MUST 退化为可解释的既定默认并记录该退化

#### Scenario: 运营与骑手角色落在消费端首页

- **WHEN** 主角色为运营（`OPERATOR`）或骑手（`WORKER`）
- **THEN** 落地路由为 `/`，MUST NOT 落在 `/ops` 或 `/rider`——两条端在本期 PC 端零页面，原落地路由会直接落「页面不存在」

#### Scenario: 经营端角色落地为经营工作台

- **WHEN** 主角色为经营端用户（`MERCHANT`）或供应商（`SUPPLIER`）
- **THEN** 落地路由为 `/workspace`，MUST NOT 落在 `/`——根命名空间是消费端首页，经营身份落在那里会同时出现「经营侧栏 + 消费端内容」

#### Scenario: 监管端角色落地为监管工作台

- **WHEN** 主角色为监管端用户（`REGULATOR`）
- **THEN** 落地路由为 `/supervise`，MUST NOT 落在 `/`

#### Scenario: 来路落在无权命名空间时不据此落地

- **WHEN** 登录页收到守卫写入的来路 `/`（根命名空间，属消费端首页），而本次登录的主角色为经营端或监管端
- **THEN** 落地路由取该角色的映射值（`/workspace` 或 `/supervise`），MUST NOT 落在 `/`

#### Scenario: 来路为本角色可进入的深链时仍回跳

- **WHEN** 登录页收到守卫写入的来路 `/shops/mer_202601001`（共享能力域，只判登录）
- **THEN** 登录成功后回到该深链，MUST NOT 丢弃来路改落角色首页

#### Scenario: 落地表未登记的角色退化为首页并留记录

- **WHEN** 主角色取值不在落地表的已知取值内
- **THEN** 落地路由退化为 `/`，并留下一条可解释的记录（开发期可见），MUST NOT 抛错、MUST NOT 按角色名前缀猜测路由