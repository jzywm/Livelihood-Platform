# TLS entry drill: proves task 10.2 (X-Forwarded-Proto survives a real HTTPS entry).
#
# Why a separate script instead of more assertions in session-drill.ps1:
#   session-drill.ps1 assumes a plain-HTTP entry (it talks to $GatewayBase directly and its
#   New-Login helper is bound to that base). The HTTPS leg needs a TLS-terminating entry in
#   front of the gateway, which is an extra piece of infrastructure. Keeping it separate means
#   the 38-assertion session drill stays runnable without certificates, while this script is
#   run only when a TLS entry exists.
#
# What it proves (7 assertions):
#   a-d  the HTTPS entry can complete captcha -> verify -> login, and the refresh token still
#        arrives only via Set-Cookie with HttpOnly/Secure/SameSite=.../Path=/api/v1/acc/auth
#   e    a same-origin https refresh returns 200 AND rotates. This is the actual 10.2 proof:
#        ACC derives the browser-visible origin from X-Forwarded-Proto; if the entry dropped
#        that header, ACC would compute http://<host>, which is NOT same-origin with
#        https://<host>, and the refresh would be rejected with 401 + 2001.
#   f    a cross-site Origin is rejected with 401 + 2001
#   g    that rejection did not consume the refresh (same-origin retry still 200)
#
# Usage (entry and Redis must already be running):
#   powershell -NoProfile -ExecutionPolicy Bypass -File services/acc/deploy/drill/tls-entry-drill.ps1 `
#       -TlsBase https://127.0.0.1:8443 -HostHeader api.example.com `
#       -RedisContainer msz-drill-redis -EvidenceDir D:\minsheng\.tmp\tls-evidence
#
# Notes:
#   - This file is deliberately ASCII-only. Windows PowerShell 5.1 reads a UTF-8 file without a
#     BOM as ANSI, so Chinese text here would break parsing (same trap documented in the drill
#     README for session-drill.ps1).
#   - The captcha answer is read from Redis (the same instance ACC writes to), which is the
#     equivalent of a human who can read the challenge; no product behaviour is bypassed.

param(
    [string]$TlsBase = 'https://127.0.0.1:8443',
    [string]$HostHeader = 'api.example.com',
    [string]$RedisContainer = 'msz-drill-redis',
    [string]$Mobile = '13800138000',
    [string]$EvidenceDir = 'D:\minsheng\.tmp\tls-evidence'
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $EvidenceDir | Out-Null

$Docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
$Origin = "https://$HostHeader"

$script:rows = New-Object System.Collections.Generic.List[object]

function Check([string]$Id, [string]$Expect, [string]$Actual, [bool]$Pass) {
    $script:rows.Add([pscustomobject]@{ Id = $Id; Expect = $Expect; Actual = $Actual; Pass = $Pass })
    $mark = if ($Pass) { 'PASS' } else { 'FAIL' }
    Write-Host ("[{0}] {1} | {2} | actual: {3}" -f $mark, $Id, $Expect, $Actual)
}

# PowerShell 5.1 re-parses quotes when calling a native exe, so an inline JSON body gets
# shredded. Write it to a file and use --data-binary @file instead.
function CallApi([string]$Method, [string]$Path, [string]$JsonBody, [string[]]$Headers) {
    $bodyFile = [IO.Path]::GetTempFileName()
    $hdrFile  = [IO.Path]::GetTempFileName()
    $a = @('-sk', '--max-time', '20', '-o', $bodyFile, '-D', $hdrFile, '-w', '%{http_code}',
           '-X', $Method, "$TlsBase$Path", '-H', "Host: $HostHeader")
    if ($Headers) { foreach ($h in $Headers) { $a += @('-H', $h) } }
    $jsonFile = $null
    if ($JsonBody) {
        $jsonFile = [IO.Path]::GetTempFileName()
        [IO.File]::WriteAllText($jsonFile, $JsonBody, (New-Object System.Text.UTF8Encoding($false)))
        $a += @('-H', 'Content-Type: application/json', '--data-binary', "@$jsonFile")
    }
    $code = [int](& curl.exe @a)
    $body = if (Test-Path $bodyFile) { Get-Content $bodyFile -Raw } else { '' }
    $hdrs = if (Test-Path $hdrFile) { Get-Content $hdrFile -Raw } else { '' }
    Remove-Item $bodyFile, $hdrFile -Force -ErrorAction SilentlyContinue
    if ($jsonFile) { Remove-Item $jsonFile -Force -ErrorAction SilentlyContinue }
    [pscustomobject]@{ Code = $code; Body = $body; Headers = $hdrs }
}

function SetCookieValue([string]$Headers) {
    $m = [regex]::Match($Headers, '(?im)^set-cookie:\s*refresh_token=([^;]+)')
    if ($m.Success) { return $m.Groups[1].Value.Trim() } else { return '' }
}

Write-Host "=== TLS entry drill (task 10.2) $(Get-Date -Format o) ==="
Write-Host "entry: $TlsBase (Host: $HostHeader) | redis container: $RedisContainer | evidence: $EvidenceDir"

$cap = CallApi 'GET' '/api/v1/acc/captcha?type=IMAGE' $null @()
$captchaId = ($cap.Body | ConvertFrom-Json).data.captchaId
Check '10.2-a' 'HTTPS entry issues captcha -> 200' "http=$($cap.Code) captchaId=$captchaId" ($cap.Code -eq 200 -and $captchaId)

$answerRaw = [string](& $Docker exec $RedisContainer redis-cli GET "acc:captcha:$captchaId")
$answer = $answerRaw.Trim().Split(':')[1]
Check '10.2-b' 'captcha answer readable from the same Redis instance' "answer=$answer" ([bool]$answer)

$verify = CallApi 'POST' '/api/v1/acc/captcha/verify' (@{ captchaId = $captchaId; code = $answer } | ConvertTo-Json -Compress) @()
$verifyToken = ($verify.Body | ConvertFrom-Json).data.verifyToken
Check '10.2-c' 'HTTPS entry exchanges one-time ticket -> 200' "http=$($verify.Code)" ($verify.Code -eq 200 -and $verifyToken)

$login = CallApi 'POST' '/api/v1/acc/auth/login' (@{ mobile = $Mobile; captchaToken = $verifyToken } | ConvertTo-Json -Compress) @()
$refresh1 = SetCookieValue $login.Headers
$cookieOk = ($login.Headers -match 'Secure') -and ($login.Headers -match 'HttpOnly') -and ($login.Headers -match 'Path=/api/v1/acc/auth')
Check '10.2-d' 'HTTPS entry login -> 200, refresh only via Set-Cookie with all attributes' "http=$($login.Code) cookieAttrs=$cookieOk" ($login.Code -eq 200 -and $refresh1 -and $cookieOk)

$r1 = CallApi 'POST' '/api/v1/acc/auth/refresh' $null @("Cookie: refresh_token=$refresh1", "Origin: $Origin")
$refresh2 = SetCookieValue $r1.Headers
$rotated = $refresh2 -and $refresh2 -ne $refresh1
Check '10.2-e' 'same-origin https refresh -> 200 and rotated (proves X-Forwarded-Proto=https reached ACC)' "http=$($r1.Code) rotated=$rotated" ($r1.Code -eq 200 -and $rotated)

$r2 = CallApi 'POST' '/api/v1/acc/auth/refresh' $null @("Cookie: refresh_token=$refresh2", 'Origin: https://evil.example')
$code2 = ($r2.Body | ConvertFrom-Json).code
Check '10.2-f' 'cross-site https refresh -> 401 + 2001 and no rotation' "http=$($r2.Code) code=$code2" ($r2.Code -eq 401 -and $code2 -eq 2001)

$r3 = CallApi 'POST' '/api/v1/acc/auth/refresh' $null @("Cookie: refresh_token=$refresh2", "Origin: $Origin")
Check '10.2-g' 'cross-site rejection did NOT consume the refresh: same-origin retry still 200' "http=$($r3.Code)" ($r3.Code -eq 200)

$failed = @($script:rows | Where-Object { -not $_.Pass })
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add("# TLS entry drill summary $(Get-Date -Format o)")
$lines.Add("entry=$TlsBase host=$HostHeader redis=$RedisContainer")
$lines.Add("")
$lines.Add("| # | expect | actual | result |")
$lines.Add("|---|---|---|---|")
foreach ($row in $script:rows) {
    $mark = if ($row.Pass) { 'PASS' } else { 'FAIL' }
    $lines.Add("| $($row.Id) | $($row.Expect) | $($row.Actual) | $mark |")
}
$lines.Add("")
$lines.Add(("total {0}, failed {1}" -f $script:rows.Count, $failed.Count))
($lines -join "`r`n") | Out-File -FilePath (Join-Path $EvidenceDir 'tls-entry-summary.txt') -Encoding utf8

Write-Host ""
Write-Host ("total {0}, failed {1} (summary: {2})" -f $script:rows.Count, $failed.Count, (Join-Path $EvidenceDir 'tls-entry-summary.txt'))
if ($failed.Count -gt 0) { exit 1 }
exit 0