# CRED 本地开发环境

> 对应变更 `prepare-cred-dev-env`；口径见 `docs/联调口径/env.md` E-09 / E-23~E-29 与 P-23；
> CRED 端口 `8085` 的迁移口径见 E-09 / P-27。
> 本机实测：Docker 29.6.2（CLI 不在 PATH）、MySQL 8.0.35（容器 3307）、Redis 7（容器 6379）。

## 1. 前置

| 项 | 要求 | 检查 |
|---|---|---|
| JDK | 17 | `java --version` |
| Maven | 3.8+ | `mvn -version` |
| Docker | Docker Desktop 已启动 | `$docker info` |
| MySQL | `mysql:8.0.35` 容器，宿主 **3307**，时区 UTC | `SHOW TABLES FROM cred;` |
| Redis | 7，宿主 **6379**，必须支持 `GETDEL` | `redis-cli GETDEL k` |

本机 Docker CLI 不在 PATH，先设置（每个新终端都要执行）：

```powershell
$dockerBin = 'C:\Users\贾锐航\AppData\Local\Programs\DockerDesktop\resources\bin'
$env:PATH = "$dockerBin;$env:PATH"
$docker = Join-Path $dockerBin 'docker.exe'
```

`$dockerBin` 同时包含 `docker-credential-desktop.exe`；不把它加入 PATH 会报
`error getting credentials - err: exec: "docker-credential-desktop"`。

## 2. 起本地容器

先看是否已有可复用实例：

```powershell
& $docker ps --format '{{.Names}} {{.Image}} {{.Ports}}'
```

### MySQL 8.0.35

```powershell
& $docker run -d --name cred-mysql `
  -p 3307:3306 `
  -e MYSQL_ROOT_PASSWORD=change_me_root `
  -e MYSQL_DATABASE=cred `
  -e MYSQL_USER=cred `
  -e MYSQL_PASSWORD=change_me_db `
  mysql:8.0.35 `
  --default-time-zone=+00:00
```

已存在 `cred-mysql` 时直接 `Start-Process`/`docker start cred-mysql`，不要重复 `run`。

### Redis

本机已有 `deploy-redis-1`（`redis:7-alpine`，6379），**直接复用**，不要再起第二个占 6379 的容器：

```powershell
& $docker exec deploy-redis-1 redis-cli PING
& $docker exec deploy-redis-1 redis-cli SET cred:probe v
& $docker exec deploy-redis-1 redis-cli GETDEL cred:probe
```

若该容器不存在，再起：

```powershell
& $docker run -d --name cred-redis -p 6379:6379 redis:7-alpine
```

### 验证

```powershell
& $docker exec cred-mysql mysql -ucred -pchange_me_db -N `
  -e "SELECT VERSION(), @@global.time_zone; SHOW DATABASES LIKE 'cred';"
# 8.0.35 / +00:00 / cred
```

## 3. 建公共号段表（不要在 CRED 迁移里复制）

```powershell
& $docker cp services/_common/src/main/resources/db/id_allocator.sql cred-mysql:/tmp/id_allocator.sql
& $docker exec cred-mysql sh -c "mysql -ucred -pchange_me_db --default-character-set=utf8mb4 cred < /tmp/id_allocator.sql"
& $docker exec cred-mysql mysql -ucred -pchange_me_db cred -N -e "SHOW TABLES;"
```

期望：`id_allocator`（Flyway 历史表在首次启动时创建）。8 张业务表由
`implement-cred-service` 落地，不在本变更。

## 4. 配置本地环境变量

```powershell
Copy-Item services/cred/.env.example services/cred/.env.local
# 编辑 .env.local：
#   CRED_DB_PASSWORD=change_me_db
#   CRED_REDIS_URI=redis://localhost:6379/0   （既有 Redis 无密码）
```

PowerShell 不自动加载 `.env.local`，用下面片段导入当前会话：

```powershell
Get-Content services/cred/.env.local | ForEach-Object {
  if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)$') {
    Set-Item -Path "env:$($matches[1])" -Value $matches[2]
  }
}
```

## 5. 构建与启动

```powershell
# 单测门禁（真实 Redis 在跑时，集成测试会实际执行）
mvn -f pom.xml -pl services/cred -am test

# 生成运行期依赖目录（不接 spring-boot-maven-plugin）
mvn -f pom.xml -pl services/cred package dependency:copy-dependencies `
  -DskipTests -DincludeScope=runtime -DoutputDirectory=target/dependency

# classpath 启动
java -cp "services/cred/target/classes;services/cred/target/dependency/*" `
  com.msz.cred.CredApplication
```

启动判据：

```powershell
Get-NetTCPConnection -LocalPort 8085 -State Listen
```

日志应出现 `HikariPool-1 - Added connection`、`Database: jdbc:mysql://localhost:3307/cred`
与 `Tomcat started on port 8085`，**不出现**「占位数据源 / 数据库调用不可用」或 Redis 连接失败。
本变更后 8 张业务表、14 个前端接口 + 2 个服务端间接口均已实现：启动后访问 `/cred/...` 返回业务响应
而不是 404，冒烟命令见 §9（首次启动由 Flyway 执行 `V1__cred_schema.sql` 建表，无需手工 DDL）。

## 6. 开发态身份头

`SPRING_PROFILES_ACTIVE=dev` 时启用 `X-User-*` 信任过滤器（生产由网关负责）：

```powershell
curl.exe -H "X-User-Id: acc_test" -H "X-User-Role: MERCHANT" `
  -H "X-Request-Id: local-trace-1" http://localhost:8085/cred/score/mine
```

缺少 `X-User-Id` → `401 + 2001`；角色必须是
`CONSUMER` / `MERCHANT` / `SUPPLIER` / `WORKER` / `REGULATOR` / `OPERATOR` 之一，
否则 `403 + 2002`。

## 7. 已知边界

- 本变更后 8 张业务表、14 个前端接口 + 2 个服务端间接口已实现（冒烟见 §9）；本环境仍只验证
  「可启动 + 可鉴权 + 可迁移」，网关与生产鉴权不在范围内。
- 外部依赖全部为 stub；`CRED_AICORE_BASE_URL` / `CRED_EMP_BASE_URL` / `CRED_TRACE_BASE_URL` /
  `CRED_DASH_BASE_URL` 留空即可，不会发起真实网络请求。
- 网关 `cred` 路由已启用（2026-11-21），缺省目标 `http://localhost:8085`；`GATEWAY_CRED_URI` 可覆盖。第一轮仍直连 8085 联调，前端经网关联调前先确认 P-10 的收口状态（见 `docs/联调口径/pending.md` P-10）。
- 本机 3306 已由既有 `deploy-mariadb-1` 占用；CRED 的 MySQL 固定用 3307，不要改成 3306。

## 8. 本地密钥生成（`CRED_CRYPTO_KEY` / `CRED_HMAC_KEY`）

两把密钥**都必须是 32 字节 Base64**（`E-28`：Base64 解码后恰好 32 字节，文本形态 44 字符，
结尾带 `=`）。AES-256-GCM（L1/L2 密文列）用 `CRED_CRYPTO_KEY`，HMAC-SHA256
（`license_no_hash` 指纹）用 `CRED_HMAC_KEY`，**两把不能相同**，也不能沿用 `.env.example` 里的
`your_crypto_key` / `your_hmac_key` 占位。生成后只写进 `services/cred/.env.local`（已被根
`.gitignore` 忽略）：**不得提交**、**不得写进 `.env.example`**、不得贴进文档/工单/聊天记录。

```powershell
# CRED_CRYPTO_KEY：取 32 字节随机数再 Base64
$cryptoKey = [Convert]::ToBase64String(
  [System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))

# CRED_HMAC_KEY：再取一次随机数（与上面必须是不同的 32 字节）
$hmacKey = [Convert]::ToBase64String(
  [System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))

# 自检：两行都应为 32，且两个值互不相等
[Convert]::FromBase64String($cryptoKey).Length
[Convert]::FromBase64String($hmacKey).Length
$cryptoKey -ne $hmacKey
```

把两条值填进 `services/cred/.env.local` 对应行（键名见 `services/cred/.env.example`）：

```text
CRED_CRYPTO_KEY=<上面 $cryptoKey 的值>
CRED_HMAC_KEY=<上面 $hmacKey 的值>
```

密钥缺失或长度不对时**应用启动直接失败**（`CryptoConfiguration` 抛 `IllegalStateException`），
日志里能直接看到「禁用明文落库（R-03）」，例如：

```text
CRED_CRYPTO_KEY 未配置：L1/L2 字段拒绝降级为明文，禁用明文落库（R-03）
CRED_HMAC_KEY 非法：Base64 解码后 16 字节，必须是 32 字节（HmacSHA256），禁用明文落库（R-03）
```

本地换钥匙后，旧密文（`merchant` / `person` 的 L1/L2 列）无法解密，测试数据需重建
（清库后重跑 §2/§3 再启动即可，不要试图改钥匙去读旧行）。

## 9. 14 + 2 个接口冒烟清单

前置：§5 的服务已在 8085 监听（`SPRING_PROFILES_ACTIVE=dev`，`X-User-*` 信任过滤器生效）。
16 条命令统一用 `curl.exe`（`-s -i` 保留状态行与响应头，便于核对 HTTP 码），逐条复制即可执行。
`X-User-Id` 的语义是 **ACC 账户号**（`CredRequests` 口径，数字；不是商户号），`X-User-Role` 取
`MERCHANT` / `WORKER` / `REGULATOR` / `CONSUMER`。路径与必填字段以 `services/cred/docs/openapi.yaml`
为准（契约只读，勿改）。

```powershell
$base     = 'http://localhost:8085'
$mid      = 'm_1234567890'   # ← 换成 ① 返回的 merchantId
$personId = 'p_1234567890'   # ← 换成 ⑩ 返回的 personId

# 前端接口：带 X-User-*（缺 X-User-Id → 401 + 2001；未知角色 → 403 + 2002）
function Invoke-Cred {
  param([string]$Method, [string]$Path, [string]$Role = 'MERCHANT',
        [string]$Account = '10001', [string]$Body)
  $curlArgs = @('-s', '-i', '-X', $Method, "$base$Path",
                '-H', "X-User-Id: $Account", '-H', "X-User-Role: $Role")
  $tmp = $null
  if ($Body) {
    # 请求体经 UTF-8 临时文件交给 curl，避免中文经 Windows 命令行编码走样
    $tmp = [System.IO.Path]::GetTempFileName()
    [System.IO.File]::WriteAllText($tmp, $Body, (New-Object System.Text.UTF8Encoding($false)))
    $curlArgs += @('-H', 'Content-Type: application/json', '--data-binary', "@$tmp")
  }
  & curl.exe @curlArgs
  if ($tmp) { Remove-Item $tmp -ErrorAction SilentlyContinue }
}

# 服务端间接口：只带 X-Internal-Token（真实值由部署方注入，E-26/P-23；缺失/不匹配 → 401）
function Invoke-CredInternal {
  param([string]$Path, [string]$Body, [string]$Token = '<your_internal_token>')
  $tmp = [System.IO.Path]::GetTempFileName()
  [System.IO.File]::WriteAllText($tmp, $Body, (New-Object System.Text.UTF8Encoding($false)))
  & curl.exe -s -i -X POST "$base$Path" -H 'Content-Type: application/json' `
    -H "X-Internal-Token: $Token" --data-binary "@$tmp"
  Remove-Item $tmp -ErrorAction SilentlyContinue
}
```

> 占位约定：`<your_internal_token>`、`m_1234567890`、`p_1234567890`、`10001` 全是示例值；真实
> Token 由部署方注入（E-26/P-23），任何真值都不得出现在文档、工单或仓库里；调用时把
> `$Token` 换成实际值（请求头形如 `X-Internal-Token: <your_internal_token>`）。

### 9.1 前端 14 个 operation

建议按编号顺序跑：①→⑭；其中 ⑫⑬ 需要先跑 §9.2 ⑮ 造出分数行，否则是 `404 + 3006`。

**① `POST /cred/merchant`** — 商户入驻（A-01）· 角色 `MERCHANT`
```powershell
Invoke-Cred POST /cred/merchant 'MERCHANT' '10001' '{"licenseNo":"91130100MA0TEST0001","licenseImageKey":"cert/oss/2026/01/license001.jpg","legalPerson":"张伟","scope":"餐饮服务；食品销售","category":"餐饮"}'
```
期望 `200` + `"code":0`：`data.merchantId` 以 `m_` 开头（填回 `$mid`）、`data.auditStatus=PENDING`；
同一账户重复入驻 → `422 + 3008`；缺 `legalPerson` / `category` 等必填 → `400 + 1001`。

**② `GET /cred/merchants`** — 找好店列表（A-02）· 角色不限
```powershell
Invoke-Cred GET '/cred/merchants?page=1&pageSize=500'
```
期望 `200`：`data.pageSize` 被夹紧为 **100**（传 500 不报错），`data.list` 按 `creditScore` 降序；
可选筛选 `category` / `keyword` / `minScore`（中文值先 `[uri]::EscapeDataString('餐饮')` 再拼进 URL）。

**③ `GET /cred/merchants/audit`** — 监管全量核验（A-02）· 角色 `REGULATOR`
```powershell
Invoke-Cred GET '/cred/merchants/audit?page=1&pageSize=20' 'REGULATOR'
```
期望 `200`：`data.list[]` 含 `certStatus`（`VALID`/`EXPIRING`/…）与 `anomalyTags`；换成
`Invoke-Cred GET '/cred/merchants/audit' 'MERCHANT'` → `403 + 2002`。

**④ `GET /cred/merchants/{merchantId}`** — 一店一档聚合（A-02）· 角色不限
```powershell
Invoke-Cred GET "/cred/merchants/$mid"
```
期望 `200`：`data` 四块 `archive` / `priceList` / `commitment` / `ageGate` 齐全
（未标注承诺时 `commitment` 为 `null`，`ageGate.restricted` 默认 `false`）；
不存在的商户 → `404 + 3006`。

**⑤ `PUT /cred/merchants/{merchantId}`** — 档案维护（A-03）· 角色 `MERCHANT`（仅本人）
```powershell
Invoke-Cred PUT "/cred/merchants/$mid" 'MERCHANT' '10001' '{"scope":"餐饮服务；食品销售（更新）"}'
```
期望 `200`：`data.updatedAt` 为本次留痕时间；换其他账户调用 → `403 + 2002`，
未入驻商户 → `422 + 3005`。

**⑥ `GET /cred/merchants/{merchantId}/price`** — 价目表查询（A-04）· 角色不限
```powershell
Invoke-Cred GET "/cred/merchants/$mid/price"
```
期望 `200`：未维护过时 `items=[]`、`version=0`、`history=[]`；维护后返回当前版本 + 历史版本列表；
商户不存在 → `404 + 3006`。

**⑦ `PUT /cred/merchants/{merchantId}/price`** — 价目表维护（A-04）· 角色 `MERCHANT`（仅本人）
```powershell
Invoke-Cred PUT "/cred/merchants/$mid/price" 'MERCHANT' '10001' '{"items":[{"name":"农药(除草剂)","spec":"500ml/瓶","unit":"瓶","price":15.5}],"version":0}'
```
期望 `200`：`data.version` = 旧版本 + 1（首次为 `1`），写入即公示（`PUBLISHED`，P-19 无争议态）；
同一 `version` 再提交一次 → `422 + 3007`（乐观锁冲突）。

**⑧ `PUT /cred/merchants/{merchantId}/commitment`** — 未成年人禁入承诺（A-05）· 角色 `MERCHANT`
```powershell
Invoke-Cred PUT "/cred/merchants/$mid/commitment" 'MERCHANT' '10001' '{"commit":true}'
```
期望：类目含「娱乐」/「网吧」→ `200` + `data.status=COMMITTED`；其他类目 → `422 + 3007`
（先用 `10002` 账户入驻一个 `"category":"娱乐"` 的商户可验证成功路径）；
撤销用 `'{"commit":false,"reason":"smoke-revoke"}'` → `200` + `REVOKED`（撤销无原因 → `400 + 1001`）。

**⑨ `PUT /cred/merchants/{merchantId}/age-gate`** — 未成年人禁购标记（A-09）· 角色 `MERCHANT`
```powershell
Invoke-Cred PUT "/cred/merchants/$mid/age-gate" 'MERCHANT' '10001' '{"restricted":true}'
```
期望 `200`：`data.restricted=true`、`data.updatedAt` 非空；非本人且非监管 → `403 + 2002`。

**⑩ `POST /cred/persons`** — 一人一档建档（A-06）· 角色 `WORKER`（或 `CONSUMER`）
```powershell
Invoke-Cred POST /cred/persons 'WORKER' '20001' '{"occupation":"厨师","healthCertKeys":["cert/oss/2026/01/health001.jpg"]}'
```
期望 `200` + `"code":0`：`data.personId` 以 `p_` 开头（填回 `$personId`）、`data.auditStatus=PENDING`；
同一账户重复建档 → `422 + 3008`。

**⑪ `GET /cred/persons/{personId}`** — 人员档案（A-06）· 仅本人或 `REGULATOR`
```powershell
Invoke-Cred GET "/cred/persons/$personId" 'WORKER' '20001'
```
期望 `200`：`data.name` 为脱敏形态（如 `李*华`）、`data.healthCert.status=PENDING`，响应**无**身份证号；
换 `20002` 账户读 → `403 + 2002`；不存在 → `404 + 3006`。

**⑫ `GET /cred/scores/{subjectId}`** — 信用分构成（A-07）· 角色不限
```powershell
Invoke-Cred GET "/cred/scores/$mid"
```
期望：先跑 §9.2 ⑮（把 `subjectId` 换成 `$mid`）后有 `200`（`data.subjectType=MERCHANT`、`data.dims`
两维，权重 `0.6` / `0.4`）；无分行时 `404 + 3006`。
供应商分用 `GET /cred/scores/9001`（⑯ 之后 `subjectType=SUPPLIER`）。

**⑬ `GET /cred/score/mine`** — 我的信用分（A-07）· 角色 `MERCHANT` / `WORKER` / `CONSUMER`
```powershell
Invoke-Cred GET /cred/score/mine 'MERCHANT' '10001'
```
期望：⑮ 对**本人商户 `$mid`** 上报后 `200`，`data.subjectId` 即 `$mid`（按登录主体定位，**不接受**任何
身份查询参数），`data.deductions` 为扣分明细数组；账户无档案/无分行 → `404 + 3006`。
`X-User-Id` 必须是**数字**（ACC 账户号）；非数字（如 `acc_test`）按「无档案」返回 `404 + 3006`。

**⑭ `GET /cred/redblack`** — 红黑榜公示（A-07）· 角色不限
```powershell
Invoke-Cred GET '/cred/redblack?page=1&pageSize=500&listType=RED' 'CONSUMER' '20001'
```
期望 `200`：`data.pageSize` 夹紧为 **100**；`list` 为空属正常（榜单每日 02:00 才刷新，且无 ≥85 分主体），
`type` 只取 `MERCHANT` / `PERSON` / `SUPPLIER`，`listType` 只取 `RED` / `BLACK`，非法枚举 → `400 + 1002`。

### 9.2 服务端间 2 个 endpoint（前端勿调）

**⑮ `POST /cred/score/events`** — 评分事件上报（EMP/TRADE/TICKET/AICORE → CRED）
```powershell
Invoke-CredInternal /cred/score/events '{"subjectId":"m_1","subjectType":"MERCHANT","eventType":"TRADE_REVIEW","points":10,"source":"TRADE","bizId":"smoke-6-2-biz-1"}'
```
期望 `200` + `"code":0`：`data.subjectId=m_1`、`data.score` = 旧分 + `points`（夹紧 0~100，首次为 `10`）、
`data.version` 递增（首次 `1`）；**同 `source + bizId` 再发一次 → 分数只变一次**（幂等重放，仍 `200`）；
`points < 0` 时 `deductions` 追加一条可申诉明细（`GET /cred/score/mine` 可见）。
把第三次参数传 `''`（`Invoke-CredInternal /cred/score/events '<body>' ''`）即**不带
`X-Internal-Token`** → `401 + 2001`。

**⑯ `POST /cred/score/supplier`** — 供应商信用分回写（TRACE → CRED）
```powershell
Invoke-CredInternal /cred/score/supplier '{"supplierId":"9001","score":82.5,"trusted":true,"dims":[{"name":"资质","weight":0.3,"score":90},{"name":"履约","weight":0.3,"score":85.5},{"name":"口碑","weight":0.3,"score":70},{"name":"贡献","weight":0.1,"score":60}]}'
```
期望 `200` + `"code":0`：回显 `data.supplierId=9001`、`data.score=82.5`、四维 `dims`、
`data.trusted=true`、`data.updatedAt` 非空；`supplierId` 走裸十进制（`m_`/`p_` 前缀 → `1002`，
CRED 不给供应商发号）；`dims` 至少一维（契约 required，缺 → `400 + 1001`）。
不带 `X-Internal-Token`（第三次参数传 `''`）→ `401 + 2001`。
回写后 `GET /cred/scores/9001` 读到同一份分数：`subjectType=SUPPLIER`、`score=82.50`。