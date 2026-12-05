# Spec Delta

## ADDED Requirements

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