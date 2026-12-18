Option Explicit
Dim fso, sh, root, ps1, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
ps1 = root & "\scripts\launch-test-build.ps1"
If Not fso.FileExists(ps1) Then
  MsgBox "Cannot find launcher script:" & vbCrLf & ps1 & vbCrLf & "Please keep the test workspace intact.", vbExclamation, "1-2-Player Test Build"
  WScript.Quit 1
End If
cmd = "powershell.exe -NoProfile -NonInteractive -Sta -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """"
sh.Run cmd, 0, False
