using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class Launcher
{
    private static string Quote(string value)
    {
        return "\"" + (value ?? string.Empty).Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    }

    [STAThread]
    private static void Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string app = Path.Combine(dir, "1-2-Player-app.exe");
        string log = Path.Combine(dir, "launcher.log");
        try { File.AppendAllText(log, DateTime.Now.ToString("s") + " dir=" + dir + " app=" + app + " exists=" + File.Exists(app) + "\r\n"); } catch { }
        if (!File.Exists(app))
        {
            try { File.AppendAllText(log, "missing app\r\n"); } catch { }
            MessageBox.Show(
                "找不到 1-2-Player-app.exe。\n请确认整个 dist\\1-2-Player 目录完整。",
                "1-2-Player",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return;
        }

        var arguments = new StringBuilder("--no-sandbox");
        foreach (string arg in args)
        {
            arguments.Append(' ').Append(Quote(arg));
        }
        try { File.AppendAllText(log, "args=" + arguments + "\r\n"); } catch { }

        try
        {
            var startInfo = new ProcessStartInfo(app)
            {
                Arguments = arguments.ToString(),
                WorkingDirectory = dir,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            startInfo.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
            Process.Start(startInfo);
            try { File.AppendAllText(log, "started\r\n"); } catch { }
        }
        catch (Exception ex)
        {
            try { File.AppendAllText(log, "error=" + ex + "\r\n"); } catch { }
            MessageBox.Show(
                "启动失败：\n" + ex.Message,
                "1-2-Player",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }
}
