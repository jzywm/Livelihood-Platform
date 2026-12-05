# 实名通道 WireMock 替身（tasks 3.3 / design D3）

ACC 的实名通道网关（`services/acc/src/main/java/com/msz/acc/infrastructure/gateway/RealnameChannelGateway.java`）
只打两个地址：

| 方法 | 路径 | ACC 侧行为 |
| --- | --- | --- |
| `POST` | `/realname/authorize` | 只判 2xx（非 2xx → 4001，超时 → 5002），响应体不解析 |
| `GET` | `/realname/result/{bizId}` | 解析扁平字段 `openId` / `name` / `idNo` / `pass`（缺字段按 `null`/`false` 处理） |

本目录的 `mappings/*.json` 是官方 WireMock stub 映射格式，
`fixedDelayMilliseconds: 3`（design D3 要求固定 1–5ms，避免替身把自身延迟叠加进注册 P95）。

## 1. 获取 wiremock-standalone（三选一）

仓库构建已把 3.9.1 拉进本地 Maven 仓库，通常第一条即可命中（本机验证走 ①；②③ 供
本地仓库没有该 jar 的环境，需能访问 Maven Central）：

```powershell
# ① 直接用本地 Maven 仓库里的 jar（无需下载）
$jar = "$env:USERPROFILE\.m2\repository\org\wiremock\wiremock-standalone\3.9.1\wiremock-standalone-3.9.1.jar"
Test-Path $jar
```

```powershell
# ② 用 Maven 拷到 .tmp/tools/（仓库根执行）
mvn -q org.apache.maven.plugins:maven-dependency-plugin:3.6.1:copy `
  -Dartifact=org.wiremock:wiremock-standalone:3.9.1 -DoutputDirectory=.tmp/tools
```

```powershell
# ③ 直接下载（.tmp/tools/ 已被忽略，不留仓库垃圾）
New-Item -ItemType Directory -Force .tmp/tools | Out-Null
curl.exe -fL -o .tmp/tools/wiremock-standalone-3.9.1.jar `
  https://repo1.maven.org/maven2/org/wiremock/wiremock-standalone/3.9.1/wiremock-standalone-3.9.1.jar
```

需要 JDK 11+（本机 17 可用）。

## 2. 启动（仓库根执行）

```powershell
java -jar $jar --port 9999 --root-dir testdata/fixtures/wiremock --disable-banner
```

```bash
# bash / Git Bash
java -jar "$HOME/.m2/repository/org/wiremock/wiremock-standalone/3.9.1/wiremock-standalone-3.9.1.jar" \
  --port 9999 --root-dir testdata/fixtures/wiremock --disable-banner
```

- `--port 9999` 与 ACC 默认值对齐：`AccProperties.Channel#realnameBaseUrl = http://localhost:9999`
  （`services/acc/src/main/java/com/msz/acc/config/AccProperties.java`）。
- `--root-dir testdata/fixtures/wiremock`：WireMock 从 `<root-dir>/mappings/` 加载本目录的映射。
- 端口被占用时换 `--port <port>`，同时把 ACC 的 `acc.channel.realname-base-url` 改到同一端口。

## 3. 验证两个 stub（HTTP 200）

```powershell
# ① POST /realname/authorize
curl.exe -sS -X POST 'http://localhost:9999/realname/authorize' `
  -H 'Content-Type: application/json' `
  -d '{"bizId":"rz_1001","mobile":"13800138000","role":"CONSUMER"}' `
  -w "`nHTTP %{http_code} in %{time_total}s`n"

# ② GET /realname/result/{bizId}
curl.exe -sS 'http://localhost:9999/realname/result/rz_1001' `
  -w "`nHTTP %{http_code} in %{time_total}s`n"
```

期望（实测）：

```text
{"ok":true}
HTTP 200 in 0.012s                # ① 授权发起（本机实测 0.01–0.05s，含 loopback/调度开销）
{"openId":"openid-rz_1001","name":"张三丰","idNo":"130123199001011234","pass":true}
HTTP 200 in 0.030s                # ② 回查（同上；openId 按 bizId 派生）
```

`time_total` 是含本机 loopback 与调度开销的端到端墙钟，不是 stub 自身耗时：本机无延迟请求
（`/__admin/*`、404）同样是 8–40ms，而 200ms 延迟探针实测约 225ms，说明延迟参数确实生效。
要单独采集替身耗时，见 design D3 的「替身响应时间单独采集」。

## 4. 把 ACC 指向替身

```powershell
# 方式一：启动参数（临时覆盖，优先级最高）
java -jar services/acc/target/acc-*.jar --acc.channel.realname-base-url=http://localhost:9999

# 方式二：环境变量（Spring relaxed binding）
$env:ACC_CHANNEL_REALNAME_BASE_URL = "http://localhost:9999"
```

再按 `POST /acc/register` 跑一次注册，即可观察 `realname_record` 落 `REALNAMING` 业务单。

## 5. 停止

前台运行时 `Ctrl+C`；后台/残留进程按端口清理：

```powershell
Get-NetTCPConnection -LocalPort 9999 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

## 6. 口径与约束

- 与 `services/acc/docs/test-plan.md` §3.3 的「WireMock 作第三方通道 mock」一致，不引入新工具。
- 两个 stub 均固定 `fixedDelayMilliseconds: 3`，不随机、不按比例；修改延迟须同时改本文件与映射，
  并保持落在 design D3 的 1–5ms 区间。
- `GET /realname/result/{bizId}` 的 `openId` 按 bizId 派生为 `openid-<bizId>`。这是刻意设计：
  `realname_record` 有 `UNIQUE KEY uk_open_id (open_id)`，若 1 万个 bizId 返回同一 `openId`，
  第 2 条回调会命中 `RealnameCallbackFlow` ⑤ 的 openId 判重并直接返回首个账户，账户行不再增长。
- 路径模式限定 `[A-Za-z0-9_]+`（真实 bizId 形如 `rz_<id>`，满足）；模板直接把路径段拼进 JSON 字符串，
  不要用含引号/空格的 bizId。
- `name` / `idNo` 是固定假数据（张三丰 / 130123199001011234，与 `CallbackSecurityTest` 的语料同源），
  符合 test-plan §8「合法格式但非真实数据」。
- 本替身既**不校验**也**不签发**回调签名：回调签名是压测侧（JMeter JSR223 / `perf/sign-callback.mjs`）
  用 `testdata/fixtures/callback-template.json` 实时计算的，见 `../callback-template.json` 与
  `../../../perf/sign-callback.mjs`。