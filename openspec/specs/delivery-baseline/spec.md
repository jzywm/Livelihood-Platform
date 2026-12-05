# 交付基线能力规范

## Purpose

定义「交付基线」能力：让仓库在任意新环境（换机器、新克隆、CI 容器）上可复现地跑通，并留下可核对的结论，使「能跑吗」「绿还是红」不依赖记忆与原仓库的历史战绩。

## Requirements

### Requirement: 三条命令可复现跑通

仓库 SHALL 提供三条可独立执行的验证命令：前端 `pnpm install --frozen-lockfile` 与 `pnpm test`、Java 侧 `mvn -q verify`、Python 侧 `pytest`。三条命令 MUST 在干净环境（无 `node_modules`、无 `target/`、无虚拟环境）上执行并返回可判定的退出码。任一命令失败时 MUST 输出失败条目，MUST NOT 以「原仓库曾通过」替代本仓结果。

#### Scenario: 干净环境执行三条命令

- **WHEN** 在一个只装了 Node、JDK 17、Maven、Python 3.12 的新环境里克隆本仓库
- **THEN** 三条命令依次可执行，各自返回明确的退出码与用例统计

#### Scenario: 命令失败不得被静默放过

- **WHEN** 三条命令中任一条返回非零退出码
- **THEN** 该命令的失败条目（模块、用例名、报错）被记录进基线台账，不得改写成「通过」或直接省略

### Requirement: 基线台账

仓库 SHALL 维护根目录 `BASELINE.md`，逐条记录每次基线执行的：日期、环境（OS 版本、Node / JDK / Maven / Python 版本）、模块、用例总数、通过数、跳过数、失败数与退出码。失败数非 0 时 MUST 同时登记每条失败的分诊结论（类别、归属、证据）。台账 MUST 只登记实际执行过的结果；未在本仓执行过的历史数字 MUST 标注来源仓库，MUST NOT 与本仓结果混列。

#### Scenario: 台账可追溯到某次执行

- **WHEN** 有人质疑某服务的用例数
- **THEN** 台账中该行给出日期、环境与退出码，可据以判断结论是否属于本仓

#### Scenario: 历史数字须标注来源

- **WHEN** 文档引用了一个来自原仓库的用例数
- **THEN** 该数字旁标注来源仓库与日期，不得呈现为本仓基线

#### Scenario: 失败行必须带分诊结论

- **WHEN** 某次基线执行的失败数大于 0
- **THEN** 台账为该次登记的每一条失败都给出类别、归属与证据，MUST NOT 只留一个失败总数

### Requirement: 失败分诊与归因

门禁出现失败时，系统 MUST 对每条失败给出分诊结论：类别（产品缺陷 / 用例缺陷 / 环境或负载）、归属（文件与变更）、证据（复跑命令与结果）。任一条失败 MUST NOT 仅以「属于其他变更的文件」为由关闭；在归属方修好之前，本次门禁 MUST 保留该条为未完成并注明归属，MUST NOT 在门禁记录里写「通过」。

#### Scenario: 红灯被归属到其他变更

- **WHEN** 全量测试的某条失败被判定落在另一个变更的文件上
- **THEN** 分诊结论仍登记在本仓台账，本次门禁项保持未完成并注明归属变更，MUST NOT 记为通过

#### Scenario: 用例缺陷的关闭方式

- **WHEN** 失败被判定为用例缺陷（断言写死或环境耦合）
- **THEN** 修正断言或补隔离后再复跑，MUST NOT 通过放宽、跳过或删除断言使其变绿

### Requirement: 依赖编排一键启动

仓库 SHALL 提供根级 `infra/docker-compose.yml`，用一条命令启动本仓 Java 侧与前端联调所需的最小依赖（MySQL 8 与 Redis 7）。启动后各依赖 MUST 可连通，且 MUST NOT 要求使用者先手工安装数据库或缓存服务。

#### Scenario: 一条命令起依赖

- **WHEN** 使用者执行 `docker compose -f infra/docker-compose.yml up -d`
- **THEN** MySQL 与 Redis 均进入可用状态，端口与 `docs/联调口径/env.md` 的登记值一致

#### Scenario: 依赖未起时的症状可识别

- **WHEN** 依赖未启动而直接运行需要数据库的服务
- **THEN** 失败信息指向依赖不可达，而不是被误判为代码缺陷

### Requirement: 环境模板齐备

每个可部署服务 SHALL 拥有自己的 `.env.example` 模板，模板中每个变量 MUST 在 `docs/联调口径/env.md` 有对应 `E-` 条目。模板 MUST NOT 包含真实密钥、真实内网地址或生产口令；缺失模板的服务 MUST NOT 把变量塞进其他端的模板。

#### Scenario: 新服务不留模板空位

- **WHEN** 检查任一可部署服务的目录
- **THEN** 存在 `.env.example`，且其中每个变量都能在登记表中查到编号

#### Scenario: 模板不含真实凭据

- **WHEN** 审查任一 `.env.example`
- **THEN** 敏感取值一律为占位符（如 `your_`、`changeme`），不含任何可直接使用的真实凭据

### Requirement: 门禁本地与 CI 同口径

仓库 SHALL 提供 CI 流水线与本地提交钩子，二者 MUST 执行同一组校验命令（前端 lint / typecheck / test、Java verify、规格校验）。任一校验失败 MUST 阻断合并或提交，MUST NOT 仅以告警形式放行。本地钩子被绕过时，CI MUST 给出同样的判定。

#### Scenario: 本地提交被阻断

- **WHEN** 提交内容使任一校验失败
- **THEN** 提交钩子非零退出并打印失败项，提交不成立

#### Scenario: 绕过钩子后 CI 仍判红

- **WHEN** 使用者以绕过钩子的方式推送
- **THEN** CI 执行同一组校验并判红，合并被阻断

### Requirement: 未验证数字不得作为结论

仓库内的状态说明、README 与架构文档在陈述「已通过 / 已覆盖」时 MUST 附可追溯依据（基线台账行、CI 运行或命令输出）。未在本仓执行过的验证 MUST 被标注为待验证，不得以既成事实的措辞出现。

#### Scenario: 状态声明必须可追溯

- **WHEN** 文档声明某服务「已通过 N 个用例」
- **THEN** 该声明能指向台账中对应的一行或一次 CI 运行

#### Scenario: 未验证状态如实标注

- **WHEN** 某模块在本仓从未执行过验证
- **THEN** 其状态标注为「未验证」，而不是「已完成」

### Requirement: 数据源按配置在占位与真库之间切换

`acc` 的数据源 SHALL 由配置决定：`acc.db-url` 为空时 MUST 使用占位实现并保持「任何 DB 调用明确失败」的既有语义；非空时 MUST 使用真实连接池，并在启动期由迁移建表，迁移失败 MUST fail-fast 而非降级为占位。两种形态的切换 MUST 只靠配置，MUST NOT 需要改代码或重新打包。

#### Scenario: 未配置库时保持占位

- **WHEN** 启动时未提供 `acc.db-url`
- **THEN** 服务以占位数据源启动成功，涉及 DB 的调用按既有语义明确失败

#### Scenario: 配置真库时迁移建表

- **WHEN** 提供 `acc.db-url` 且库可连
- **THEN** 启动期执行 `db/migration` 建表，服务就绪后账户相关读写可用

#### Scenario: 真库不可达即启动失败

- **WHEN** 提供了 `acc.db-url` 但连接失败或迁移失败
- **THEN** 启动以非零退出并给出可读原因，MUST NOT 静默退回占位数据源

### Requirement: 服务进程可一条命令启动

每个后端服务 SHALL 产出可直接以 `java -jar` 启动的可执行包，MUST NOT 依赖 IDE 或 Maven 插件前缀在线可用。启动 MUST 由一条可复制执行的命令完成；该命令 MUST 在启动前校验本服务的必需环境变量，缺项时 MUST fail-fast 并列出缺失的变量名，MUST NOT 打印其取值。服务因配置缺失而启动失败时，MUST NOT 只抛出框架内部堆栈。

#### Scenario: 可执行包可独立启动

- **WHEN** 执行一次不带测试的构建后，以一个服务的可执行包启动
- **THEN** 进程正常监听该服务端口，且无需 IDE 或在线 Maven 插件参与

#### Scenario: 缺环境变量时启动前报错

- **WHEN** 某必需环境变量未设置，用启动命令拉起该服务
- **THEN** 启动在之前即终止并列出缺失的变量名，不进入框架初始化

#### Scenario: 启动命令可复制执行

- **WHEN** 按运行文档里的命令逐条执行
- **THEN** 依赖与服务依次就绪，命令无需按个人环境改写
