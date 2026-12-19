#Requires -Version 5.1
<#
  一键抓取：在任何一台装了 Node 22+ 的电脑上双击「一键抓取.bat」即可。

  做的事情：同步共享数据库 → 抓取 → 下载附件 → 导出静态数据 → 推送站点 → 回写共享数据库。
  历史数据放在仓库的 state 分支里，换电脑不会从零开始，也不会重复收录。

  参数（可选）：
    -Full    历史回补：把每个栏目的历史公告翻到底。新电脑第一次跑、或发现漏抓时用。
    -NoPush  只抓本地看，不往 GitHub 推。
    -NoOpen  结束后不自动打开线上页面。
#>
[CmdletBinding()]
param(
  [switch]$Full,
  [switch]$NoPush,
  [switch]$NoOpen
)

$ErrorActionPreference = 'Continue'
$env:NODE_NO_WARNINGS = '1'
$env:TZ = 'Asia/Shanghai'

$Root = Split-Path -Parent $PSScriptRoot
$CrawlerDir = Join-Path $Root 'crawler'
$DbPath = Join-Path $CrawlerDir 'data\zsb.db'
$TokenFile = Join-Path $Root '.local\github-token'
$SiteDir = Join-Path $Root 'web\public'

function Write-Step([string]$Text) {
  Write-Host ''
  Write-Host "▶ $Text" -ForegroundColor Cyan
}
function Write-Detail([string]$Text) {
  Write-Host "  $Text" -ForegroundColor DarkGray
}
function Write-Note([string]$Text) {
  Write-Host "  $Text" -ForegroundColor Yellow
}
function Fail([string]$Text) {
  Write-Host ''
  Write-Host "✕ $Text" -ForegroundColor Red
  exit 1
}

# 执行外部命令并把输出原样打出来，失败时抛错。
function Invoke-Native([string]$File, [string[]]$Arguments, [string]$WorkDir) {
  Push-Location $WorkDir
  try {
    $output = & $File @Arguments 2>&1 | Out-String
    $code = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  if ($output.Trim()) { Write-Host $output.TrimEnd() }
  if ($code -ne 0) { throw "$File $($Arguments -join ' ') 失败（退出码 $code）" }
  return $output
}

function Invoke-Npm([string[]]$Arguments, [string]$WorkDir) {
  return Invoke-Native 'npm' $Arguments $WorkDir
}

function Push-Branch([string]$Branch, [string]$TempDir, [string]$Token, [string]$Slug) {
  Push-Location $TempDir
  try {
    & git init -q | Out-Null
    & git checkout -q -b $Branch | Out-Null
    # 关掉 autocrlf，免得每次推送都刷一屏「LF will be replaced by CRLF」
    & git -c core.autocrlf=false add -A | Out-Null
    # 内容没变化就不用推了（数据库这轮没写进新东西时会出现）
    if (-not (& git status --porcelain)) { return $false }
    & git -c core.autocrlf=false -c user.name='zsb-radar-bot' `
          -c user.email='zsb-radar-bot@users.noreply.github.com' `
          commit -q -m "$Branch`: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "提交 $Branch 失败" }
    $out = $null
    for ($attempt = 1; $attempt -le 3; $attempt++) {
      $out = & git push -f "https://x-access-token:$Token@github.com/$Slug.git" "${Branch}:${Branch}" 2>&1 | Out-String
      if ($LASTEXITCODE -eq 0) { return $true }
      # 国内到 GitHub 的连接时不时被重置，重试几次比直接报错有用
      if ($attempt -lt 3) {
        Write-Note "推送 $Branch 中断，3 秒后重试（$attempt/3）"
        Start-Sleep -Seconds 3
      }
    }
    $masked = $out -replace [regex]::Escape($Token), '***'
    throw "推送 $Branch 失败：$masked"
  } finally {
    Pop-Location
  }
}

$startedAt = Get-Date

Write-Host ''
Write-Host '  护理专升本雷达 · 本地抓取' -ForegroundColor White
Write-Host '  ────────────────────────────────────────' -ForegroundColor DarkGray

# ── 1. 环境 ───────────────────────────────────────────────
Write-Step '检查环境'

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail '没找到 Node.js。装一下 22 或更高版本：https://nodejs.org/zh-cn/download' }
$nodeVersion = (& node -v).Trim()
$nodeMajor = [int]($nodeVersion.TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 22) { Fail "Node 版本太低（当前 $nodeVersion），需要 22 及以上。升级：https://nodejs.org/zh-cn/download" }
Write-Detail "Node $nodeVersion"

$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) { Fail '没找到 git。装一下：https://git-scm.com/download/win' }
Write-Detail "git $((& git --version) -replace '^git version ', '')"

Set-Location $Root
$remote = (& git remote get-url origin 2>$null)
if (-not $remote) { Fail '当前目录不是仓库，或没有配置 origin 远程地址。' }
if ($remote -match 'github\.com[:/](?<slug>[^/]+/[^/]+?)(\.git)?$') {
  $slug = $Matches['slug']
} else {
  Fail "无法从 origin 解析仓库地址：$remote"
}
Write-Detail "仓库 $slug"

# ── 2. 授权 ───────────────────────────────────────────────
$token = $null
if (-not $NoPush) {
  Write-Step '准备 GitHub 授权'

  if ($env:ZSB_TOKEN) {
    $token = $env:ZSB_TOKEN.Trim()
    Write-Detail '使用环境变量 ZSB_TOKEN'
  } elseif (Test-Path $TokenFile) {
    $token = (Get-Content $TokenFile -Raw).Trim()
    Write-Detail "使用已保存的 token（$TokenFile）"
  } else {
    $gh = Get-Command gh -ErrorAction SilentlyContinue
    if ($gh) {
      $ghToken = (& gh auth token 2>$null)
      if ($LASTEXITCODE -eq 0 -and $ghToken) {
        $token = $ghToken.Trim()
        Write-Detail '复用本机 gh 的登录状态'
      }
    }
  }

  if (-not $token) {
    Write-Note '这台电脑第一次跑，需要一次性授权（之后会记住）。'
    Write-Host '  1. 打开 https://github.com/settings/tokens?type=beta'
    Write-Host '  2. 生成 token，给这个仓库 Contents: Read and write 权限'
    Write-Host '  3. 粘贴到下面，回车'
    Write-Host ''
    $pasted = Read-Host '  Token'
    if (-not $pasted) { Fail '没有拿到 token，无法发布站点。只想本地抓取请加 -NoPush 参数。' }
    $token = $pasted.Trim()
    New-Item -ItemType Directory -Force -Path (Split-Path $TokenFile) | Out-Null
    Set-Content -Path $TokenFile -Value $token -NoNewline -Encoding ASCII
    Write-Detail "已保存到 $TokenFile（不会提交到仓库）"
  }
} else {
  Write-Step '跳过授权（-NoPush 只抓本地）'
}

# ── 3. 同步共享数据库 ──────────────────────────────────────
Write-Step '同步共享数据库'

$stateBase = $null
& git fetch origin state 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) {
  $stateBase = (& git rev-parse origin/state).Trim()

  # 本地库比远端新，说明上次抓到的东西还没推上去，先留着，别被覆盖
  $remoteTime = (& git log -1 --format=%cI origin/state 2>$null)
  $localNewer = $false
  if ((Test-Path $DbPath) -and $remoteTime) {
    $localNewer = (Get-Item $DbPath).LastWriteTimeUtc -gt ([datetime]$remoteTime).ToUniversalTime()
  }

  if ($localNewer) {
    Write-Note '本地库比共享库新（上次没推上去），本次沿用本地库。'
  } else {
    & git restore --source=origin/state --worktree -- 'crawler/data/zsb.db' 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Write-Note '共享数据库恢复失败，本次从本地库继续。'
    } else {
      Remove-Item "$DbPath-wal", "$DbPath-shm" -Force -ErrorAction SilentlyContinue
      Write-Detail "已同步 state 分支（$($stateBase.Substring(0, 7))）"
    }
  }
} else {
  Write-Note 'state 分支还不存在，本次运行结束后会创建。'
}

# ── 4. 依赖 ───────────────────────────────────────────────
if (-not (Test-Path (Join-Path $CrawlerDir 'node_modules'))) {
  Write-Step '安装依赖（第一次需要几分钟）'
  Invoke-Npm @('ci') $CrawlerDir | Out-Null
} else {
  Write-Detail '依赖已就绪'
}

# ── 5. 抓取 ───────────────────────────────────────────────
Write-Step '抓取公告'

if ($Full) {
  Write-Detail '历史回补：翻到底，耗时较长'
  Invoke-Native 'npx' @('tsx', 'src/backfill.ts', '--all') $CrawlerDir | Out-Null
}

$crawlOut = Invoke-Npm @('run', 'crawl') $CrawlerDir
$newMatch = [regex]::Match($crawlOut, '新增 (\d+) 条，变更 (\d+) 条，失败 (\d+) 处')
if ($newMatch.Success) {
  Write-Detail "新增 $($newMatch.Groups[1].Value) 条，变更 $($newMatch.Groups[2].Value) 条，失败 $($newMatch.Groups[3].Value) 处"
}

Write-Step '下载附件'
$attOut = Invoke-Npm @('run', 'attachments') $CrawlerDir
$attMatch = [regex]::Match($attOut, '落盘 (\d+)')
if ($attMatch.Success) { Write-Detail "新下载 $($attMatch.Groups[1].Value) 个附件" }

# ── 6. 邮件（本机没配 SMTP 就跳过，只打印） ────────────────
if ($env:SMTP_HOST -and $env:SMTP_USER -and $env:SMTP_PASS -and $env:MAIL_TO) {
  Write-Step '发送邮件提醒'
  try {
    Invoke-Npm @('run', 'notify') $CrawlerDir | Out-Null
  } catch {
    Write-Note "邮件没发出去：$($_.Exception.Message)"
    Write-Note '不影响站点更新，未推送的记录会留到下次。'
  }
} else {
  Write-Detail '本机没配 SMTP，跳过邮件（线上 Actions 会照常发）'
}

# ── 7. 导出 ───────────────────────────────────────────────
Write-Step '导出静态数据'
Invoke-Npm @('run', 'export') $CrawlerDir | Out-Null

$index = Get-Content (Join-Path $SiteDir 'data\index.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Detail "共 $($index.total) 条公告"

# ── 8. 发布 ───────────────────────────────────────────────
$siteUrl = "https://$($slug.Split('/')[0]).github.io/$($slug.Split('/')[1])/"

if ($NoPush) {
  Write-Step '已跳过发布（-NoPush）'
  Write-Host "  本地看效果：node scripts/preview.mjs  然后打开 http://localhost:5173" -ForegroundColor DarkGray
} else {
  Write-Step '发布站点'
  $siteTmp = Join-Path $env:TEMP 'zsb-site-push'
  Remove-Item $siteTmp -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Path $siteTmp -Force | Out-Null
  Copy-Item (Join-Path $SiteDir '*') $siteTmp -Recurse -Force
  New-Item -ItemType File -Path (Join-Path $siteTmp '.nojekyll') -Force | Out-Null
  Push-Branch 'site' $siteTmp $token $slug | Out-Null
  Remove-Item $siteTmp -Recurse -Force -ErrorAction SilentlyContinue
  Write-Detail "已推送到 site 分支"

  Write-Step '回写共享数据库'
  # 先把 WAL 合并回主库，否则拷出来的 zsb.db 缺最后一次写入
  Invoke-Npm @('run', 'db:checkpoint') $CrawlerDir | Out-Null

  & git fetch origin state 2>$null | Out-Null
  $stateNow = if ($LASTEXITCODE -eq 0) { (& git rev-parse origin/state).Trim() } else { $null }
  if ($stateBase -and $stateNow -and $stateNow -ne $stateBase) {
    Write-Note '另一台电脑刚刚推送过数据库，这次不覆盖，免得把它新抓的公告冲掉。'
    Write-Note '下次运行会自动同步到最新。'
  } else {
    $stateTmp = Join-Path $env:TEMP 'zsb-state-push'
    Remove-Item $stateTmp -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Path (Join-Path $stateTmp 'crawler\data') -Force | Out-Null
    Copy-Item $DbPath (Join-Path $stateTmp 'crawler\data\zsb.db') -Force
    try {
      Push-Branch 'state' $stateTmp $token $slug | Out-Null
      Write-Detail '共享数据库已更新'
    } catch {
      # 站点已经发出去了，库没同步不算失败：下次运行会检测到本地库更新、自动补推
      Write-Note "共享数据库没推上去：$($_.Exception.Message)"
      Write-Note '站点已更新，下次运行会自动补推共享库。'
    }
    Remove-Item $stateTmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

# ── 9. 收尾 ───────────────────────────────────────────────
$elapsed = [int]((Get-Date) - $startedAt).TotalSeconds
Write-Host ''
Write-Host '  ────────────────────────────────────────' -ForegroundColor DarkGray
Write-Host "  完成，用时 ${elapsed}s，库里共 $($index.total) 条公告" -ForegroundColor Green
if (-not $NoPush) {
  Write-Host "  线上地址 $siteUrl" -ForegroundColor Green
  Write-Host '  GitHub Pages 要 30 秒到 1 分钟才更新，刷新太快会看到旧页面。' -ForegroundColor DarkGray
  if (-not $NoOpen) { Start-Process $siteUrl }
}
Write-Host ''
