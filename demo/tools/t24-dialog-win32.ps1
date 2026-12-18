param([int]$TargetPid, [string]$FilePath)
$ErrorActionPreference = "Stop"
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class D24 {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc e, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr h, EnumProc e, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageW")] public static extern IntPtr SendText(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll", EntryPoint="SendMessageW")] public static extern IntPtr SendPtr(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassNameW(h, s, 256); return s.ToString(); }
  public static string Txt(IntPtr h) { var s = new StringBuilder(1024); GetWindowTextW(h, s, 1024); return s.ToString(); }
  public static IntPtr Child(IntPtr dlg, string cls, int id) { IntPtr r = IntPtr.Zero; EnumChildWindows(dlg, (h, l) => { if (GetDlgCtrlID(h) == id && Cls(h) == cls) { r = h; return false; } return true; }, IntPtr.Zero); return r; }
  public static IntPtr FindDialog(int tp) { IntPtr found = IntPtr.Zero; EnumWindows((h, l) => { if (!IsWindowVisible(h)) return true; uint p; GetWindowThreadProcessId(h, out p); if ((int)p != tp) return true; string t = Txt(h); if (t.Length == 0 || t == "1-2-Player") return true; if (Child(h, "Edit", 1148) != IntPtr.Zero || Child(h, "Edit", 1001) != IntPtr.Zero) { found = h; return false; } return true; }, IntPtr.Zero); return found; }
}
"@
[Console]::OutputEncoding = [Text.Encoding]::ASCII
$deadline = [DateTime]::UtcNow.AddMilliseconds(12000)
$dlg = [IntPtr]::Zero
while ([DateTime]::UtcNow -lt $deadline) { $dlg = [D24]::FindDialog($TargetPid); if ($dlg -ne [IntPtr]::Zero) { break }; Start-Sleep -Milliseconds 100 }
if ($dlg -eq [IntPtr]::Zero) { Write-Output "DIALOG_NOT_FOUND"; exit 2 }
$edit = [D24]::Child($dlg, "Edit", 1148); if ($edit -eq [IntPtr]::Zero) { $edit = [D24]::Child($dlg, "Edit", 1001) }
$btn = [D24]::Child($dlg, "Button", 1)
if ($edit -eq [IntPtr]::Zero -or $btn -eq [IntPtr]::Zero) { Write-Output ("DIALOG_CHILDREN_MISSING edit=" + $edit + " btn=" + $btn); exit 3 }
[D24]::SendText($edit, 0x000C, [IntPtr]::Zero, $FilePath) | Out-Null
Start-Sleep -Milliseconds 250
$now = [D24]::Txt($edit)
if ($now -ne $FilePath) { [D24]::SendText($edit, 0x000C, [IntPtr]::Zero, $FilePath) | Out-Null; Start-Sleep -Milliseconds 250; $now = [D24]::Txt($edit) }
$okText = ($now -eq $FilePath)
[D24]::SendPtr($btn, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
Start-Sleep -Milliseconds 250
Write-Output ("DIALOG_OK edit=" + $okText + " btnText=" + [D24]::Txt($btn) + " dlgTitle=" + [D24]::Txt($dlg))
exit 0