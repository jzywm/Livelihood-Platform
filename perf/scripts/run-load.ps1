#Requires -Version 5.1
<#
.SYNOPSIS
  ACC 四跳压测 CLI 运行包装（OpenSpec add-load-test-harness · tasks 4.1~4.5 · design D2）。

.DESCRIPTION
  运行必须走 CLI：`jmeter -n -t perf/acc-load-test.jmx -l <jtl> -q <props> -e -o <dashboard>`。
  GUI 只用于编排/调试，不用于正式运行（D2）。

  前置：
    1. JMeter 5.6（命令行 `jmeter` 或 -JmeterBin 指定 jmeter.bat 路径）；
    2. JDK 17；MySQL Connector/J 放进 JMeter 的 lib/；
    3. ACC 8080、网关 8081、MySQL 127.0.0.1:3307、Redis、WireMock 9999 已启动；
    4. ACC 以 `ACC_CAPTCHA_TEST_MODE=true` + `SPRING_PROFILES_ACTIVE` 非 prod 启动；
    5. Flyway V3 已应用（wallet_flow_202609~202612 四张表，G2 交付）。

  环境变量（不把口令写进 JMX）：
    ACC_INTERNAL_TOKEN    内部令牌（X-Internal-Token）
    ACC_CALLBACK_SECRET   回调 HMAC 密钥
    ACC_JDBC_USER         数据库账号
    ACC_JDBC_PASSWORD     数据库口令
    ACC_JDBC_URL          可选，默认 jdbc:mysql://127.0.0.1:3307/acc?...

.EXAMPLE
  pwsh -File perf/scripts/run-load.ps1
  pwsh -File perf/scripts/run-load.ps1 -Threads 10 -Loops 1     # 单次旅程/10 次旅程调试
#>
[CmdletBinding()]
param(
    [string]$JmeterBin = 'jmeter',
    [ValidateRange(1, 10000)][int]$Threads = 500,
    [ValidateRange(1, 1000)][int]$Loops = 20,
    [string]$GatewayBase = 'http://127.0.0.1:8081',
    [string]$AccBase = 'http://127.0.0.1:8080',
    [string]$AicoreBase = 'http://127.0.0.1:8083',
    [string]$AssistBase = 'http://127.0.0.1:8082',
    [string]$CredBase = 'http://127.0.0.1:8085',
    [string]$DeliveryBase = 'http://127.0.0.1:8084',
    [string]$ProdBase = 'http://127.0.0.1:8086',
    [string]$ProfileBase = 'http://127.0.0.1:8088',
    [string]$TradeBase = 'http://127.0.0.1:8087',
    [string]$InternalToken = $env:ACC_INTERNAL_TOKEN,
    [string]$CallbackSecret = $env:ACC_CALLBACK_SECRET,
    [string]$JdbcUrl = $(if ($env:ACC_JDBC_URL) { $env:ACC_JDBC_URL } else { 'jdbc:mysql://127.0.0.1:3307/acc?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC&characterEncoding=utf8' }),
    [string]$JdbcUser = $env:ACC_JDBC_USER,
    [string]$JdbcPassword = $env:ACC_JDBC_PASSWORD,
    [string]$ResultDir = '',
    [int]$ExpectedSeconds = 600,
    [switch]$SkipVersionCheck,
    [switch]$SkipPluginCheck,
    [switch]$NoDashboard,
    [switch]$CheckWallClock
)

$ErrorActionPreference = 'Stop'

function Fail([string]$Message) {
    Write-Host "[run-load] ERROR $Message" -ForegroundColor Red
    exit 2
}

function Split-Base([string]$Name, [string]$Base) {
    try {
        $uri = [System.Uri]$Base
    } catch {
        Fail "$Name 不是合法 URL：$Base"
    }
    if ($uri.Scheme -ne 'http' -and $uri.Scheme -ne 'https') {
        Fail "$Name 只支持 http/https：$Base"
    }
    return @{ Host = $uri.Host; Port = $uri.Port; Base = $Base.TrimEnd('/') }
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Jmx = Join-Path $RepoRoot 'perf\acc-load-test.jmx'
$Csv = Join-Path $RepoRoot 'testdata\accounts\mobiles-10k.csv'
$Template = Join-Path $RepoRoot 'testdata\fixtures\callback-template.json'
if (-not (Test-Path $Jmx)) { Fail "计划不存在：$Jmx" }
if (-not (Test-Path $Csv)) { Fail "CSV 不存在：$Csv" }
if (-not (Test-Path $Template)) { Fail "回调模板不存在：$Template" }

$missing = @()
if (-not $InternalToken) { $missing += 'ACC_INTERNAL_TOKEN / -InternalToken' }
if (-not $CallbackSecret) { $missing += 'ACC_CALLBACK_SECRET / -CallbackSecret' }
if (-not $JdbcUser) { $missing += 'ACC_JDBC_USER / -JdbcUser' }
if (-not $JdbcPassword) { $missing += 'ACC_JDBC_PASSWORD / -JdbcPassword' }
if ($missing.Count -gt 0) {
    Fail ("缺少环境变量：" + ($missing -join '；') + '。这些值不写进 JMX，按环境注入。')
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail '找不到 node（摘要/曲线脚本需要 Node 24）' }

$gateway = Split-Base 'GatewayBase' $GatewayBase
$acc = Split-Base 'AccBase' $AccBase
$aicore = Split-Base 'AicoreBase' $AicoreBase
$assist = Split-Base 'AssistBase' $AssistBase
$cred = Split-Base 'CredBase' $CredBase
$delivery = Split-Base 'DeliveryBase' $DeliveryBase
$prod = Split-Base 'ProdBase' $ProdBase
$profile = Split-Base 'ProfileBase' $ProfileBase
$trade = Split-Base 'TradeBase' $TradeBase

function ConvertTo-JavaPropertiesValue([string]$Value) {
    # 写 UTF-8（无 BOM），但非 ASCII 用 Java Properties 的 \uXXXX 转义：
    # JMeter 5.6 的 -q 读取走 Properties.load(InputStream)（ISO-8859-1），裸 UTF-8 中文会被读坏。
    $builder = New-Object System.Text.StringBuilder
    foreach ($ch in $Value.ToCharArray()) {
        $code = [int][char]$ch
        if ($ch -eq '\') {
            [void]$builder.Append('\\')
        } elseif ($ch -eq "`n") {
            [void]$builder.Append('\n')
        } elseif ($ch -eq "`r") {
            [void]$builder.Append('\r')
        } elseif ($ch -eq "`t") {
            [void]$builder.Append('\t')
        } elseif ($code -lt 0x20 -or $code -gt 0x7E) {
            [void]$builder.AppendFormat('\u{0:X4}', $code)
        } else {
            [void]$builder.Append($ch)
        }
    }
    return $builder.ToString()
}

if (-not $ResultDir) {
    $ResultDir = Join-Path $RepoRoot ("perf\results\acc-load-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
}
$ResultDir = [System.IO.Path]::GetFullPath($ResultDir)
New-Item -ItemType Directory -Force -Path $ResultDir | Out-Null
$Jtl = Join-Path $ResultDir 'acc-load.jtl'
$JmeterLog = Join-Path $ResultDir 'jmeter.log'
$DashboardDir = Join-Path $ResultDir 'html'

# 版本门槛：JMeter 5.6（design D2）。用 -SkipVersionCheck 可跳过，但结果口径不再保证。
if (-not $SkipVersionCheck) {
    try {
        $versionOutput = (& $JmeterBin -v 2>&1 | Out-String)
    } catch {
        Fail "无法执行 '$JmeterBin -v'：$($_.Exception.Message)。请把 JMeter 5.6 的 bin 加入 PATH 或用 -JmeterBin 指定。"
    }
    if ($versionOutput -notmatch '5\.6') {
        Fail ("需要 JMeter 5.6，实际输出：" + (($versionOutput -split "`n" | Select-Object -First 3) -join ' '))
    }
    Write-Host "[run-load] JMeter: $(($versionOutput -split "`n" | Select-Object -First 1).Trim())"
}

# 插件门槛：Precise Throughput Timer 来自 jpgc-casutg（design D4），缺失会在计划启动时才 ClassNotFound。
if (-not $SkipPluginCheck) {
    $jmeterCommand = Get-Command $JmeterBin -ErrorAction SilentlyContinue
    $jmeterHome = $null
    if ($jmeterCommand -and $jmeterCommand.Source) {
        $binDir = Split-Path $jmeterCommand.Source -Parent
        if ((Split-Path $binDir -Leaf) -ieq 'bin') {
            $jmeterHome = Split-Path $binDir -Parent
        }
    }
    if (-not $jmeterHome -and $env:JMETER_HOME) {
        $jmeterHome = $env:JMETER_HOME
    }
    if (-not $jmeterHome) {
        Fail "无法解析 JMETER_HOME（找不到 $JmeterBin 的 bin 目录，且未设置 JMETER_HOME），无法校验 jpgc-casutg 插件。"
    }
    $extDir = Join-Path $jmeterHome 'lib\ext'
    $casutg = @(Get-ChildItem -Path $extDir -Filter 'jpgc-casutg-*.jar' -ErrorAction SilentlyContinue)
    $pluginManager = @(Get-ChildItem -Path $extDir -Filter 'jmeter-plugins-manager-*.jar' -ErrorAction SilentlyContinue)
    if ($casutg.Count -eq 0) {
        Fail ("缺少 Precise Throughput Timer 插件（jpgc-casutg）。`n" +
            "  方式一：安装 jmeter-plugins-manager（仅安装入口，仍需在 Plugins Manager 里安装 'jpgc - Custom Thread Groups'）；`n" +
            "  方式二：把 jpgc-casutg-*.jar 放入 $extDir（即 %JMETER_HOME%\lib\ext）。`n" +
            "  当前解析 JMETER_HOME=$jmeterHome")
    }
    Write-Host "[run-load] plugin check OK: jpgc-casutg=$($casutg.Count) jmeter-plugins-manager=$($pluginManager.Count) ($extDir)"
}

# 运行必须 CLI（D2）：jmeter -n -t ... -l ... -q ... -e -o ...
# 所有属性写入系统临时目录（不在仓库内），再用 -q 加载：避免 JDBC URL 里的 & 被 cmd.exe 当作命令分隔符，
# 同时让令牌/口令不出现在进程命令行、也不落进 perf/results/。
$PropsFile = Join-Path ([System.IO.Path]::GetTempPath()) ("acc-load-" + [guid]::NewGuid().ToString('N') + ".properties")
$RepoPrefix = [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
$PropsFull = [System.IO.Path]::GetFullPath($PropsFile)
if ($PropsFull.StartsWith($RepoPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
    Fail "临时属性文件落在仓库内（$PropsFull），拒绝写入令牌/口令。"
}
$props = [ordered]@{
    'accThreads'          = "$Threads"
    'accLoops'            = "$Loops"
    'accGatewayBase'      = $gateway.Base
    'accGatewayHost'      = $gateway.Host
    'accGatewayPort'      = "$($gateway.Port)"
    'accDirectBase'       = $acc.Base
    'accDirectHost'       = $acc.Host
    'accDirectPort'       = "$($acc.Port)"
    'accAicoreHost'       = $aicore.Host
    'accAicorePort'       = "$($aicore.Port)"
    'accAssistHost'       = $assist.Host
    'accAssistPort'       = "$($assist.Port)"
    'accCredHost'         = $cred.Host
    'accCredPort'         = "$($cred.Port)"
    'accDeliveryHost'     = $delivery.Host
    'accDeliveryPort'     = "$($delivery.Port)"
    'accProdHost'         = $prod.Host
    'accProdPort'         = "$($prod.Port)"
    'accProfileHost'      = $profile.Host
    'accProfilePort'      = "$($profile.Port)"
    'accTradeHost'        = $trade.Host
    'accTradePort'        = "$($trade.Port)"
    'accInternalToken'    = $InternalToken
    'accCallbackSecret'   = $CallbackSecret
    'accJdbcUrl'          = $JdbcUrl
    'accJdbcUser'         = $JdbcUser
    'accJdbcPassword'     = $JdbcPassword
    'accCsvPath'          = 'testdata/accounts/mobiles-10k.csv'
    'accCallbackTemplate' = 'testdata/fixtures/callback-template.json'
    # D8：关闭自动重试；429 单列，不重试叠加 IP 桶。
    'httpclient4.retrycount' = '0'
    'httpsampler.retrycount' = '0'
    # Dashboard / JTL 字段：失败率、429、JDBC 断言结果都要有据可查。
    'jmeter.save.saveservice.output_format' = 'csv'
    'jmeter.save.saveservice.print_field_names' = 'true'
    'jmeter.save.saveservice.timestamp_format' = 'ms'
    'jmeter.save.saveservice.default_delimiter' = ','
    'jmeter.save.saveservice.assertion_results' = 'all'
    'jmeter.save.saveservice.assertion_results_failure_message' = 'true'
    'jmeter.save.saveservice.bytes' = 'true'
    'jmeter.save.saveservice.latency' = 'true'
    'jmeter.save.saveservice.connect_time' = 'true'
    'jmeter.save.saveservice.thread_counts' = 'true'
    'jmeter.save.saveservice.subresults' = 'false'
    'jmeter.save.saveservice.response_data' = 'false'
    'jmeter.save.saveservice.samplerData' = 'false'
    'jmeter.save.saveservice.requestHeaders' = 'false'
    'jmeter.save.saveservice.responseHeaders' = 'false'
    'jmeter.reportgenerator.overall_granularity' = '60000'
}
$propLines = @()
foreach ($key in $props.Keys) {
    $propLines += "$key=$(ConvertTo-JavaPropertiesValue ([string]$props[$key]))"
}
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllLines($PropsFile, [string[]]$propLines, $Utf8NoBom)
Write-Host "[run-load] secrets: UTF-8 无 BOM（非 ASCII 以 \uXXXX 转义），临时文件退出即删：$PropsFile"

$jmeterArgs = @(
    '-n',
    '-t', $Jmx,
    '-l', $Jtl,
    '-j', $JmeterLog,
    '-q', $PropsFile
)
if (-not $NoDashboard) {
    $jmeterArgs += @('-e', '-o', $DashboardDir)
}

Write-Host "[run-load] threads=$Threads loops=$Loops journeys=$($Threads * $Loops) expectedSeconds=$ExpectedSeconds"
Write-Host "[run-load] gateway=$($gateway.Base) acc=$($acc.Base) jdbc=$JdbcUrl"
Write-Host "[run-load] resultDir=$ResultDir"

Write-Host "[run-load] self-check: secrets temp file outside repo = OK"
$jmeterExit = 1
$jmeterError = $null
Push-Location $RepoRoot
try {
    & $JmeterBin @jmeterArgs
    $jmeterExit = $LASTEXITCODE
} catch {
    $jmeterError = $_.Exception.Message
    $jmeterExit = 127
} finally {
    Pop-Location
    if (Test-Path -LiteralPath $PropsFile) {
        Remove-Item -LiteralPath $PropsFile -Force -ErrorAction SilentlyContinue
        Write-Host "[run-load] 临时属性文件已删除（含令牌/口令）：$PropsFile"
    }
}
if ($jmeterError) {
    Fail "JMeter 启动失败：$jmeterError"
}

if (-not (Test-Path $Jtl)) {
    Fail "JMeter 未生成 JTL（exit=$jmeterExit）；查看 $JmeterLog"
}

# 三块口径：从 JTL 重算（失败率不含 429），并把摘要注入 Dashboard。
$expectedJourneys = $Threads * $Loops
$summarizeArgs = @(
    (Join-Path $RepoRoot 'perf\scripts\summarize-jtl.mjs'),
    '--jtl', $Jtl,
    '--log', $JmeterLog,
    '--out', $ResultDir,
    '--coverage', (Join-Path $RepoRoot 'perf\COVERAGE.md'),
    '--expected-journeys', "$expectedJourneys",
    '--expected-seconds', "$ExpectedSeconds"
)
if (-not $NoDashboard) {
    $dashboardIndex = Join-Path $DashboardDir 'index.html'
    if (Test-Path $dashboardIndex) {
        $summarizeArgs += @('--html', $dashboardIndex)
    }
}
if ($CheckWallClock) {
    $summarizeArgs += '--check'
}
& node @summarizeArgs
$summaryExit = $LASTEXITCODE

$curveArgs = @(
    (Join-Path $RepoRoot 'perf\scripts\rate-curve.mjs'),
    '--jtl', $Jtl,
    '--out', $ResultDir,
    '--expected-seconds', "$ExpectedSeconds",
    '--expected-journeys', "$expectedJourneys"
)
if ($CheckWallClock) {
    $curveArgs += '--check'
}
& node @curveArgs
$curveExit = $LASTEXITCODE

Write-Host "[run-load] DONE jmeterExit=$jmeterExit summaryExit=$summaryExit curveExit=$curveExit"
Write-Host "[run-load] summary : $ResultDir\summary.json"
Write-Host "[run-load] dashboard: $(if ($NoDashboard) { '(skipped)' } else { Join-Path $DashboardDir 'index.html' })"
Write-Host "[run-load] rate    : $ResultDir\rate-curve.md"

if ($jmeterExit -ne 0) { exit $jmeterExit }
if ($summaryExit -ne 0) { exit $summaryExit }
if ($curveExit -ne 0) { exit $curveExit }
exit 0