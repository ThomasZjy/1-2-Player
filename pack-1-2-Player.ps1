# 生成免安装版：dist\1-2-Player
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File .\pack-1-2-Player.ps1
param(
  [string]$OutDir = "dist",
  [string]$AbsTarget = "",
  [string]$SourceTag = $env:PT_SOURCE_TAG,
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root

function Assert-UnderRoot([string]$Path) {
  $full = [System.IO.Path]::GetFullPath($Path)
  $base = [System.IO.Path]::GetFullPath($root)
  if (-not $full.StartsWith($base, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "输出路径不在项目目录内：$full"
  }
}

if (-not $SkipBuild -and -not (Test-Path -LiteralPath (Join-Path $root "dist-react\index.html"))) {
  throw "缺少 dist-react。请先运行：pnpm build:react"
}

if ($AbsTarget) {
  $target = [System.IO.Path]::GetFullPath($AbsTarget)
} else {
  $target = Join-Path $root (Join-Path $OutDir "1-2-Player")
  Assert-UnderRoot $target
}

Write-Host "[1/6] 清理输出目录：$target"
if (Test-Path -LiteralPath $target) {
  Remove-Item -LiteralPath $target -Recurse -Force
}
New-Item -ItemType Directory -Path $target -Force | Out-Null

Write-Host "[2/6] 复制 Electron 运行时"
$appDir = Join-Path $root "runtime\resources\app"
$runtimeUserData = Join-Path $root "runtime\user-data"
robocopy (Join-Path $root "runtime") $target /E /NFL /NDL /NJH /NJS /R:1 /W:1 /XD $appDir $runtimeUserData | Out-Null
$legacyUserData = Join-Path $target "user-data"
if (Test-Path -LiteralPath $legacyUserData) {
  Remove-Item -LiteralPath $legacyUserData -Recurse -Force
}
$legacyApp = Join-Path $target "resources\app"
if (Test-Path -LiteralPath $legacyApp) {
  Remove-Item -LiteralPath $legacyApp -Recurse -Force
}

Write-Host "[2.5/6] 精简语言包（只保留中英文）"
$localeDir = Join-Path $target "locales"
if (Test-Path -LiteralPath $localeDir) {
  Get-ChildItem -LiteralPath $localeDir -Filter *.pak | Where-Object { $_.Name -notin @("zh-CN.pak", "en-US.pak") } | Remove-Item -Force
}

Write-Host "[3/6] 复制应用代码"
$packedApp = Join-Path $target "resources\app"
New-Item -ItemType Directory -Path $packedApp -Force | Out-Null
foreach ($dir in @("main", "renderer", "shared", "dist-react", "maya", "assets")) {
  $source = Join-Path $root $dir
  if (-not (Test-Path -LiteralPath $source)) { throw "缺少目录：$source" }
  robocopy $source (Join-Path $packedApp $dir) /E /XD "__pycache__" /NFL /NDL /NJH /NJS /R:1 /W:1 | Out-Null
}

$pkgText = [System.IO.File]::ReadAllText((Join-Path $root "package.json"), [System.Text.Encoding]::UTF8)
$pkg = $pkgText | ConvertFrom-Json
$packedPkg = [ordered]@{
  name = "1-2-player"
  productName = "1-2-Player"
  version = [string]$pkg.version
  private = $false
  license = "GPL-3.0-only"
  description = "1-2-Player 本地审片与剪辑播放器"
  main = "main/main.js"
}
$packedJson = $packedPkg | ConvertTo-Json
[System.IO.File]::WriteAllText(
  (Join-Path $packedApp "package.json"),
  $packedJson,
  (New-Object System.Text.UTF8Encoding($false))
)

Write-Host "[4/6] 复制内置 FFmpeg"
robocopy (Join-Path $root "resources\ffmpeg") (Join-Path $target "resources\ffmpeg") /E /NFL /NDL /NJH /NJS /R:1 /W:1 | Out-Null

Write-Host "[5/6] 重命名可执行文件"
$exe = Join-Path $target "playbacktool.exe"
if (-not (Test-Path -LiteralPath $exe)) { throw "运行时缺少 playbacktool.exe" }
$targetAppExe = Join-Path $target "1-2-Player-app.exe"
Move-Item -LiteralPath $exe -Destination $targetAppExe

$targetExe = Join-Path $target "1-2-Player.exe"
$launcherSource = Join-Path $root "scripts\launcher.cs"
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path -LiteralPath $csc)) {
  $csc = Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319\csc.exe"
}
if (-not (Test-Path -LiteralPath $launcherSource)) { throw "缺少启动器源码：$launcherSource" }
if (-not (Test-Path -LiteralPath $csc)) { throw "找不到 .NET Framework csc.exe" }
$icon = Join-Path $packedApp "assets\icon.ico"
$cscArgs = @("/nologo", "/target:winexe", "/out:$targetExe", "/codepage:65001")
if (Test-Path -LiteralPath $icon) { $cscArgs += "/win32icon:$icon" }
$cscArgs += $launcherSource
& $csc @cscArgs | Out-Null
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $targetExe)) {
  throw "启动器编译失败：$targetExe"
}

Write-Host "[5b/8] 写入版本信息与产品名"
$rcedit = Join-Path $root "node_modules\rcedit\bin\rcedit-x64.exe"
if (Test-Path -LiteralPath $rcedit) {
  $ver = (Get-Content -LiteralPath (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version
  foreach ($exePath in @($targetExe, $targetAppExe)) {
    & $rcedit $exePath --set-icon $icon --set-file-version $ver --set-product-version $ver `
      --set-version-string "ProductName" "1-2-Player" `
      --set-version-string "FileDescription" "1-2-Player" `
      --set-version-string "CompanyName" "1-2-Player Dev" `
      --set-version-string "LegalCopyright" "Copyright (c) 2026 1-2-Player Dev" `
      --set-version-string "OriginalFilename" (Split-Path -Leaf $exePath) | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Warning "rcedit 失败：$exePath" }
  }
} else {
  Write-Warning "未找到 rcedit，跳过版本信息写入。"
}

Write-Host "[6/8] 修正可执行文件完整性级别"
# 工作区 ACL 为兼容受限进程带 Low 标签，会随继承落到新生成的 exe 上；
# Windows 会按镜像标签降低进程完整性，导致应用无法写入 %APPDATA%。这里统一改回 Medium。
# 若当前进程缺少 SeRelabelPrivilege，icacls 会拒绝；此时文件通常已是默认 Medium，不应中断打包。
$oldEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
Get-ChildItem -LiteralPath $target -Recurse -File -Include *.exe, *.dll -ErrorAction SilentlyContinue | ForEach-Object {
  try { icacls $_.FullName /setintegritylevel M 2>$null | Out-Null } catch { Write-Warning "跳过完整性设置：$($_.Exception.Message)" }
}
$ErrorActionPreference = $oldEap

Write-Host "[7/8] 生成构建信息"
$bundleName = (Get-ChildItem -LiteralPath (Join-Path $packedApp "dist-react\assets") -Filter "index-*.js" -ErrorAction SilentlyContinue | Select-Object -First 1).Name
$electronVersion = if (Test-Path -LiteralPath (Join-Path $target "version")) { (Get-Content -LiteralPath (Join-Path $target "version") -Raw).Trim() } else { "unknown" }
$pkgVersion = (Get-Content -LiteralPath (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version
$sourceTag = if ($SourceTag) { $SourceTag } else { "v$pkgVersion" }
$headCommit = ""
try { $headCommit = (git -C $root rev-parse HEAD) } catch { $headCommit = "" }
$manualPdf = Join-Path $root "docs\知识库\1-2-Player-使用手册-$pkgVersion.pdf"
if (-not (Test-Path -LiteralPath $manualPdf)) {
  throw "缺少当前版本手册 PDF：$manualPdf。请先同批生成 docs\知识库\1-2-Player-使用手册-$pkgVersion.pdf（勿再用旧 docs\manual\使用说明.pdf）"
}
$buildLines = @(
  ("built_at: {0}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss")),
  ("version: {0}" -f $pkgVersion),
  ("source_tag: {0}" -f $sourceTag),
  ("source_commit: {0}" -f $headCommit),
  ("electron: {0}" -f $electronVersion),
  ("renderer_bundle: {0}" -f $bundleName),
  ("manual_pdf: 1-2-Player-使用手册-$pkgVersion.pdf"),
  ("manual_pdf sha256: {0}" -f (Get-FileHash -LiteralPath $manualPdf -Algorithm SHA256).Hash),
  ("main/p1.js sha256: {0}" -f (Get-FileHash -LiteralPath (Join-Path $packedApp "main\p1.js") -Algorithm SHA256).Hash),
  ("main/main.js sha256: {0}" -f (Get-FileHash -LiteralPath (Join-Path $packedApp "main\main.js") -Algorithm SHA256).Hash),
  ("launcher.exe sha256: {0}" -f (Get-FileHash -LiteralPath $targetExe -Algorithm SHA256).Hash),
  ("electron-app.exe sha256: {0}" -f (Get-FileHash -LiteralPath $targetAppExe -Algorithm SHA256).Hash)
)
[System.IO.File]::WriteAllLines((Join-Path $target "BUILD_INFO.txt"), $buildLines, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "[7.5/8] 复制使用说明与许可说明"
if (-not (Test-Path -LiteralPath $manualPdf)) { throw "缺少当前版本手册 PDF：$manualPdf" }
Copy-Item -LiteralPath $manualPdf -Destination (Join-Path $target "使用说明.pdf") -Force
$licenseTxt = Join-Path $root "docs\manual\许可说明.txt"
if (Test-Path -LiteralPath $licenseTxt) { Copy-Item -LiteralPath $licenseTxt -Destination (Join-Path $target "许可说明.txt") -Force }
$changeLog = Join-Path $root "CHANGELOG.md"
if (Test-Path -LiteralPath $changeLog) { Copy-Item -LiteralPath $changeLog -Destination (Join-Path $target "CHANGELOG.md") -Force }

foreach ($doc in @("LICENSE", "NOTICE", "THIRD-PARTY.md")) {
  $src = Join-Path $root $doc
  if (Test-Path -LiteralPath $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $target $doc) -Force }
}
$ffmpegInfo = Join-Path $root "docs\ffmpeg-build-info.txt"
if (Test-Path -LiteralPath $ffmpegInfo) { Copy-Item -LiteralPath $ffmpegInfo -Destination (Join-Path $target "FFMPEG-BUILD-INFO.txt") -Force }

$sourceLines = @(
  "1-2-Player $pkgVersion 源码获取说明",
  "",
  "本程序以 GPL-3.0-only 发布，完整源码随每个发布版本提供。",
  "",
  "对应源码版本：tag $sourceTag" + $(if ($headCommit) { "（提交 $headCommit）" } else { "" }),
  "获取方式一：向发布者索取开源源码仓库地址，检出同名 tag 即为本包源码。",
  "获取方式二：若无法访问仓库，联系发布者，我们会在 7 天内提供该版本的源码归档。",
  "",
  "内置 FFmpeg 精确版本、源码、构建配置与 SHA256 见 FFMPEG-BUILD-INFO.txt。",
  "FFmpeg 6.1.1 源码见：",
  "  https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz",
  "  https://www.gyan.dev/ffmpeg/builds/",
  "",
  "第三方组件清单见 THIRD-PARTY.md，许可文本见 LICENSE 与 NOTICE。"
)
[System.IO.File]::WriteAllLines((Join-Path $target "源码获取.txt"), $sourceLines, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "[8/8] 创建快捷方式与使用说明"
$ws = New-Object -ComObject WScript.Shell
$link = $ws.CreateShortcut((Join-Path $target "1-2-Player.lnk"))
$link.TargetPath = $targetExe
$link.WorkingDirectory = $target
$link.IconLocation = (Join-Path $packedApp "assets\icon.ico")
$link.Description = "1-2-Player 本地审片与剪辑播放器"
$link.Save()

$readme = @(
  "1-2-Player 免安装版",
  "====================",
  "",
  "启动：双击 1-2-Player.exe 或 1-2-Player.lnk",
  "内部：1-2-Player-app.exe 是 Electron 本体，请勿直接启动；启动器会自动传 --no-sandbox。",
  "数据：设置与会话缓存在 %APPDATA%\1-2-Player；受限环境自动退到程序目录 .user-data",
  "内置：resources\ffmpeg\ffmpeg.exe（H.264 / PNG / WebP）",
  "说明：本目录可整体拷贝到其他 Windows 电脑，无需安装。"
) -join "`r`n"
$readme | Set-Content -LiteralPath (Join-Path $target "使用说明.txt") -Encoding UTF8

$size = (Get-ChildItem -LiteralPath $target -Recurse -File | Measure-Object -Property Length -Sum).Sum
Write-Host ("完成：{0}（{1:N0} MB）" -f $target, ($size / 1MB))
