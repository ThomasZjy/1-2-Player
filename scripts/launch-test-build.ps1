#requires -Version 5.1
# 1-2-Player 当前测试版启动器（开发构建，加载工作区 main/ 与最新 dist-react/）
# 由桌面快捷方式 -> scripts/launch-test-build.vbs 调用；只用于测试，不打包、不发版。
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'runtime\playbacktool.exe'
$userData = Join-Path $root 'dist\1-2-Player\.user-data'
$reactEntry = Join-Path $root 'dist-react\index.html'
$outDir = Join-Path $root 'demo\tools\out'
$log = Join-Path $outDir 'test-launch.log'

Add-Type -AssemblyName System.Windows.Forms

function Write-LaunchLog([string]$Message) {
  try {
    if (-not (Test-Path -LiteralPath $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
    Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $Message) -Encoding UTF8
  } catch {}
}

function Show-LaunchError([string]$Message) {
  Write-LaunchLog ('ERROR ' + $Message)
  try {
    [System.Windows.Forms.MessageBox]::Show($Message, '1-2-Player 测试版', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
  } catch {}
}

if (-not ('PtLaunch.Native' -as [type])) {
  Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
namespace PtLaunch {
  public static class Native {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int x, int y, int w, int h, bool repaint);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr insertAfter, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    public struct RECT { public int Left, Top, Right, Bottom; }
    public static IntPtr FindMainWindow(uint pid) {
      IntPtr found = IntPtr.Zero;
      EnumWindows(delegate(IntPtr h, IntPtr l) {
        uint p; GetWindowThreadProcessId(h, out p);
        if (p != pid) return true;
        var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
        var t = sb.ToString();
        if (t == "1-2-Player" || t.StartsWith("1-2-Player ")) { found = h; return false; }
        return true;
      }, IntPtr.Zero);
      return found;
    }
  }
}
"@
}

function Get-DevProcesses {
  $list = @()
  foreach ($p in @(Get-Process -Name 'playbacktool' -ErrorAction SilentlyContinue)) {
    try {
      if ($p.Path -and ([System.IO.Path]::GetFullPath($p.Path) -ieq [System.IO.Path]::GetFullPath($exe))) { $list += $p }
    } catch {}
  }
  return $list
}

function Ensure-OnScreenForeground([IntPtr]$hwnd, [string]$why) {
  if ($hwnd -eq [IntPtr]::Zero) { return $false }
  [void][PtLaunch.Native]::ShowWindow($hwnd, 9)
  Start-Sleep -Milliseconds 250

  $rect = New-Object PtLaunch.Native+RECT
  [void][PtLaunch.Native]::GetWindowRect($hwnd, [ref]$rect)
  $bestArea = 0
  foreach ($screen in [System.Windows.Forms.Screen]::AllScreens) {
    $wa = $screen.WorkingArea
    $iw = [Math]::Max(0, [Math]::Min($rect.Right, $wa.Right) - [Math]::Max($rect.Left, $wa.Left))
    $ih = [Math]::Max(0, [Math]::Min($rect.Bottom, $wa.Bottom) - [Math]::Max($rect.Top, $wa.Top))
    if (($iw * $ih) -gt $bestArea) { $bestArea = $iw * $ih }
  }
  $moved = $false
  if ($bestArea -lt (120 * 80)) {
    $wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $w = [Math]::Min(1400, [Math]::Max(1000, $wa.Width - 40))
    $h = [Math]::Min(860, [Math]::Max(640, $wa.Height - 40))
    $x = $wa.Left + [Math]::Max(0, [int](($wa.Width - $w) / 2))
    $y = $wa.Top + [Math]::Max(0, [int](($wa.Height - $h) / 2))
    [void][PtLaunch.Native]::MoveWindow($hwnd, $x, $y, $w, $h, $true)
    $moved = $true
    Start-Sleep -Milliseconds 200
  }

  $fg = [PtLaunch.Native]::GetForegroundWindow()
  $fgPid = [uint32]0
  $targetPid = [uint32]0
  $fgThread = [PtLaunch.Native]::GetWindowThreadProcessId($fg, [ref]$fgPid)
  $targetThread = [PtLaunch.Native]::GetWindowThreadProcessId($hwnd, [ref]$targetPid)
  $curThread = [PtLaunch.Native]::GetCurrentThreadId()
  [void][PtLaunch.Native]::AttachThreadInput($curThread, $targetThread, $true)
  if ($fgThread -ne 0) { [void][PtLaunch.Native]::AttachThreadInput($curThread, $fgThread, $true) }
  [void][PtLaunch.Native]::BringWindowToTop($hwnd)
  [void][PtLaunch.Native]::ShowWindow($hwnd, 9)
  [void][PtLaunch.Native]::SetWindowPos($hwnd, [IntPtr]::Zero, 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0040)
  [void][PtLaunch.Native]::SetForegroundWindow($hwnd)
  if ($fgThread -ne 0) { [void][PtLaunch.Native]::AttachThreadInput($curThread, $fgThread, $false) }
  [void][PtLaunch.Native]::AttachThreadInput($curThread, $targetThread, $false)
  Start-Sleep -Milliseconds 250

  $r2 = New-Object PtLaunch.Native+RECT
  [void][PtLaunch.Native]::GetWindowRect($hwnd, [ref]$r2)
  $fgNow = [PtLaunch.Native]::GetForegroundWindow()
  Write-LaunchLog ("focus why=$why hwnd=$hwnd moved=$moved rect=$($r2.Left),$($r2.Top),$($r2.Right),$($r2.Bottom) foregroundMatch=$($fgNow -eq $hwnd)")
  return $true
}

try {
  if (-not (Test-Path -LiteralPath $exe)) { Show-LaunchError "找不到测试版运行程序：`n$exe`n`n请确认测试工作区完整（runtime 目录未被移动或删除）。"; exit 1 }
  if (-not (Test-Path -LiteralPath $reactEntry)) { Show-LaunchError "找不到最新界面构建：`n$reactEntry`n`n请先在测试工作区运行 pnpm build:react 后再打开测试版。"; exit 1 }
  if (-not (Test-Path -LiteralPath $userData)) { New-Item -ItemType Directory -Path $userData -Force | Out-Null }

  $existing = @(Get-DevProcesses)
  foreach ($p in $existing) {
    $h = [PtLaunch.Native]::FindMainWindow([uint32]$p.Id)
    if ($h -ne [IntPtr]::Zero) {
      Write-LaunchLog "existing dev window pid=$($p.Id) hwnd=$h"
      [void](Ensure-OnScreenForeground $h 'existing')
      exit 0
    }
  }

  $env:PT_REACT = '1'
  $env:PT_APP_ROOT = $root
  $env:PT_USER_DATA = $userData
  Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

  $launchArgs = @('--no-sandbox')
  $debugPort = $env:PT_LAUNCH_DEBUG_PORT
  if ($debugPort -and ($debugPort -match '^\d{2,5}$')) {
    $launchArgs += "--remote-debugging-port=$debugPort"
    $env:PT_TEST_WINDOW = 'actual'
    Write-LaunchLog "debug port enabled: $debugPort"
  }

  $proc = Start-Process -FilePath $exe -ArgumentList $launchArgs -WorkingDirectory $root -PassThru
  Write-LaunchLog "launched pid=$($proc.Id) exe=$exe args=$($launchArgs -join ' ')"

  $hwnd = [IntPtr]::Zero
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 250
    if ($proc.HasExited) { break }
    $h = [PtLaunch.Native]::FindMainWindow([uint32]$proc.Id)
    if ($h -ne [IntPtr]::Zero) { $hwnd = $h; break }
  }
  if ($hwnd -eq [IntPtr]::Zero) {
    if ($proc.HasExited) {
      Show-LaunchError "测试版启动失败：进程提前退出（退出码 $($proc.ExitCode)）。`n`n可查看日志：`n$log"
    } else {
      Show-LaunchError "测试版已启动，但 30 秒内未检测到主窗口。`n`n可查看日志：`n$log"
    }
    exit 1
  }
  Start-Sleep -Milliseconds 700
  [void](Ensure-OnScreenForeground $hwnd 'launched')
  exit 0
} catch {
  Show-LaunchError "打开测试版时出错：`n$($_.Exception.Message)`n`n可查看日志：`n$log"
  exit 1
}
