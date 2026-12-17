param([Parameter(Position=0)][string]$Mode = 'list', [Parameter(Position=1)][int]$W = 1280, [Parameter(Position=2)][int]$H = 800, [Parameter(Position=3)][long]$Hwnd = 0)
# T19 Win32 observation helper (never injects OS input): list playbacktool top-level windows with style flags, or resize/minimize/restore/close the main window.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class W32T19 {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  public class Info { public long hwnd; public uint pid; public string cls; public bool visible; public bool topmost; public bool minimized; public bool iconic; public int x; public int y; public int w; public int h; public int exstyle; }
  public static Info[] List(int[] pids) {
    var res = new List<Info>();
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (Array.IndexOf(pids, (int)p) < 0) return true;
      var sb = new StringBuilder(256); GetClassName(h, sb, 256);
      RECT r; GetWindowRect(h, out r);
      int ex = (int)(GetWindowLongPtr(h, -20).ToInt64() & 0x7fffffff);
      res.Add(new Info { hwnd = h.ToInt64(), pid = p, cls = sb.ToString(), visible = IsWindowVisible(h), iconic = IsIconic(h), minimized = IsIconic(h), topmost = (ex & 0x8) != 0, exstyle = ex, x = r.Left, y = r.Top, w = r.Right - r.Left, h = r.Bottom - r.Top });
      return true;
    }, IntPtr.Zero);
    return res.ToArray();
  }
  public class WatchResult { public int samples; public int maxVisible; public int maxAny; public bool sawActive; }
  public static WatchResult Watch(int[] pids, int durationMs, int intervalMs) {
    var sw = System.Diagnostics.Stopwatch.StartNew(); var r = new WatchResult();
    while (sw.ElapsedMilliseconds < durationMs) {
      Info[] all = List(pids); int vis = 0; int any = 0;
      foreach (Info x in all) { if (x.cls == "Chrome_WidgetWin_1" && x.w >= 280 && x.w < 800 && x.h >= 420) { any++; if (x.visible) vis++; } }
      if (vis > r.maxVisible) r.maxVisible = vis; if (any > r.maxAny) r.maxAny = any; if (vis > 0) r.sawActive = true; r.samples++;
      System.Threading.Thread.Sleep(Math.Max(5, intervalMs));
    }
    return r;
  }
}
'@
$pids = @(Get-Process playbacktool -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.Id })
if ($pids.Count -eq 0) { if ($Mode -eq 'list') { Write-Output '[]' }; exit 0 }
$all = @([W32T19]::List($pids))
if ($Mode -eq 'watch-brush') {
  # 高频原生观察（只读，不注入输入）：$W=持续毫秒，$H=采样间隔毫秒；READY 后开始计时，供 Node 并发触发快速开关。
  if ($env:T19_WATCH_TRACE) { [System.IO.File]::AppendAllText($env:T19_WATCH_TRACE, 'enter ' + (Get-Date -Format o) + ' env=[' + $env:T19_WATCH_OUT + '] W=' + $W + ' H=' + $H + [Environment]::NewLine) }
  if ($env:T19_WATCH_OUT) { [System.IO.File]::WriteAllText($env:T19_WATCH_OUT, 'READY') } else { Write-Output 'NO_WATCH_ENV' }
  if ($env:T19_WATCH_TRACE) { [System.IO.File]::AppendAllText($env:T19_WATCH_TRACE, 'ready-written ' + (Get-Date -Format o) + [Environment]::NewLine) }
  $wr = [W32T19]::Watch([int[]]$pids, $W, $H)
  if ($env:T19_WATCH_TRACE) { [System.IO.File]::AppendAllText($env:T19_WATCH_TRACE, 'watch-done ' + (Get-Date -Format o) + [Environment]::NewLine) }
  $watchJson = ('{"ok":true,"samples":' + $wr.samples + ',"maxVisible":' + $wr.maxVisible + ',"maxAny":' + $wr.maxAny + ',"sawActive":' + $wr.sawActive.ToString().ToLower() + '}')
  if ($env:T19_WATCH_OUT) { [System.IO.File]::WriteAllText($env:T19_WATCH_OUT, $watchJson) } else { Write-Output $watchJson }
  exit 0
}
if ($Mode -eq 'list') {
  $parts = @()
  foreach ($x in $all) { $parts += ('{"hwnd":' + $x.hwnd + ',"pid":' + $x.pid + ',"cls":"' + $x.cls.Replace('\\','\\\\').Replace('"','\\"') + '","visible":' + $x.visible.ToString().ToLower() + ',"topmost":' + $x.topmost.ToString().ToLower() + ',"minimized":' + $x.minimized.ToString().ToLower() + ',"iconic":' + $x.iconic.ToString().ToLower() + ',"exstyle":' + $x.exstyle + ',"x":' + $x.x + ',"y":' + $x.y + ',"w":' + $x.w + ',"h":' + $x.h + '}') }
  Write-Output ('[' + ($parts -join ',') + ']')
  exit 0
}
if ($Hwnd -ne 0) { $main = $all | Where-Object { $_.hwnd -eq $Hwnd } | Select-Object -First 1 }
else { $main = $all | Where-Object { $_.minimized -or ($_.visible -and $_.w -ge 900 -and $_.h -ge 500) } | Sort-Object { if ($_.minimized) { 1 } else { $_.w * $_.h } } -Descending | Select-Object -First 1 }
if (-not $main) { Write-Output '{"ok":false,"error":"main window not found"}'; exit 2 }
$hwnd = [IntPtr]$main.hwnd
if ($Mode -eq 'resize-main') { [W32T19]::ShowWindow($hwnd, 9) | Out-Null; [W32T19]::SetWindowPos($hwnd, [IntPtr]::Zero, 10, 10, ($W + 16), ($H + 8), 0x0040) | Out-Null }
elseif ($Mode -eq 'minimize-main') { [W32T19]::ShowWindow($hwnd, 6) | Out-Null }
elseif ($Mode -eq 'restore-main') { [W32T19]::ShowWindow($hwnd, 9) | Out-Null }
elseif ($Mode -eq 'close-main') { [W32T19]::PostMessage($hwnd, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
else { Write-Output '{"ok":false,"error":"unknown mode"}'; exit 3 }
Write-Output ('{"ok":true,"mode":"' + $Mode + '","hwnd":' + $main.hwnd + '}')
