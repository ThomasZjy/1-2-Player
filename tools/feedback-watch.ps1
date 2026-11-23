# 反馈分诊看门脚本：由计划任务每 10 分钟调用一次。
# 作用：扫描 D:\dsh-bin\feedback\inbox 里的新诊断包，生成中文清单到 out\，并把运行结果追加到 watch.log。
$ErrorActionPreference = "Stop"
# 让 node 的中文输出按 UTF-8 解码，避免日志乱码
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = [Console]::OutputEncoding
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$feedback = if ($env:PT_FEEDBACK_DIR) { $env:PT_FEEDBACK_DIR } else { "D:\dsh-bin\feedback" }
$outDir = Join-Path $feedback "out"
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$log = Join-Path $outDir "watch.log"
$node = "D:\tools\node\node.exe"
if (-not (Test-Path -LiteralPath $node)) { $node = "node" }

$stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
try {
  $result = & $node (Join-Path $root "feedback-triage.cjs") 2>&1 | Out-String
  $line = "[$stamp] " + ($result.Trim() -replace "`r?`n", " | ")
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
} catch {
  Add-Content -LiteralPath $log -Value ("[$stamp] 失败：" + $_.Exception.Message) -Encoding UTF8
  exit 1
}
