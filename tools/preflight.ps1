# 1-2-Player 推送前自检：公开仓库之前跑一遍
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\preflight.ps1
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root
$fail = 0
function Check($name, [bool]$ok, $detail) {
  if ($ok) { Write-Host ("[OK]   " + $name) -ForegroundColor Green }
  else { Write-Host ("[FAIL] " + $name + "  " + $detail) -ForegroundColor Red; $script:fail++ }
}

# 1. 必要文件
foreach ($f in @('LICENSE','NOTICE','THIRD-PARTY.md','README.md','README.en.md','CHANGELOG.md','.gitattributes','.gitignore')) {
  Check "文件存在 $f" (Test-Path $f) "$f 缺失"
}

# 2. 版本与 tag 对齐
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$tags = @(git tag --list "v$version")
Check "存在 tag v$version" ($tags.Count -gt 0) "没有 v$version 的 tag（先 commit 再 tag 再打包）"

# 3. 忽略规则
$ignore = Get-Content .gitignore -Raw
foreach ($p in @('node_modules','dist/','release/','runtime/','.user-data')) {
  Check "忽略 $p" ($ignore -match [regex]::Escape($p)) ".gitignore 未忽略 $p"
}

# 4. 工作区干净
$dirty = @(git status --porcelain)
Check "工作区干净" ($dirty.Count -eq 0) ("未提交改动 " + $dirty.Count + " 项")

# 5. 仓库内大文件（>20MB 建议不要进 Git）
$big = @()
git -c core.quotepath=false ls-files | ForEach-Object {
  if (Test-Path $_) {
    $size = (Get-Item $_).Length
    if ($size -gt 20MB) { $big += ("{0:N1} MB  {1}" -f ($size / 1MB), $_) }
  }
}
Check "没有单个文件超过 20MB" ($big.Count -eq 0) ($big -join '; ')

# 6. 本地绝对路径残留（公开前应脱敏）
$leak = @(git grep -n -I -E 'D:\\\\dsh-bin|C:\\\\\\\\Users\\\\\\\\[A-Za-z0-9_]+' -- '*.md' 2>$null)
Check "文档没有本机绝对路径" ($leak.Count -eq 0) ("命中 " + $leak.Count + " 行，可用 <repo> / %USERPROFILE% 替换")

# 7. 许可文件不是空壳
if (Test-Path LICENSE) {
  $len = (Get-Content LICENSE -Raw).Length
  Check "LICENSE 是全文（>30000 字符）" ($len -gt 30000) ("当前 " + $len + " 字符")
}

Write-Host ""
if ($fail -gt 0) { Write-Host "$fail 项未通过，先处理再推送。" -ForegroundColor Yellow; exit 1 }
Write-Host "全部通过：可以推送到公开仓库。" -ForegroundColor Green
