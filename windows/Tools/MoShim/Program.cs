using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace BurrowWin.MoShim;

internal static class Program
{
    private static readonly Encoding OemEncoding = ResolveOemEncoding();

    private static async Task<int> Main(string[] args)
    {
        var shimDirectory = AppContext.BaseDirectory;
        var scriptPath = Path.Combine(shimDirectory, "mole.ps1");
        if (!File.Exists(scriptPath))
        {
            Console.Error.WriteLine($"Mole script not found: {scriptPath}");
            return 127;
        }

        var powerShellHost = ResolvePowerShellHost();
        // Windows PowerShell writes its console output in the system OEM code page (GBK on
        // Simplified Chinese Windows); PowerShell 7 (pwsh) writes UTF-8 when redirected.
        var childEncoding = IsPwsh(powerShellHost) ? new UTF8Encoding(false) : OemEncoding;
        var startInfo = new ProcessStartInfo
        {
            FileName = powerShellHost,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = childEncoding,
            StandardErrorEncoding = childEncoding
        };

        startInfo.ArgumentList.Add("-ExecutionPolicy");
        startInfo.ArgumentList.Add("Bypass");
        startInfo.ArgumentList.Add("-NoLogo");
        startInfo.ArgumentList.Add("-NoProfile");
        startInfo.ArgumentList.Add("-File");
        startInfo.ArgumentList.Add(scriptPath);
        foreach (var arg in args)
        {
            startInfo.ArgumentList.Add(arg);
        }

        using var process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
        try
        {
            if (!process.Start())
            {
                Console.Error.WriteLine("Mole process could not be started.");
                return 127;
            }
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            Console.Error.WriteLine(ex.Message);
            return 127;
        }

        var outputTask = ForwardOutputAsync(process);
        await outputTask.ConfigureAwait(false);
        await process.WaitForExitAsync().ConfigureAwait(false);
        return process.ExitCode;
    }

    private static async Task ForwardOutputAsync(Process process)
    {
        // Re-emit the child's text in the OEM code page, matching what a direct
        // `powershell -File mole.ps1` or `mo.cmd` run would write to the console. Writing raw
        // bytes avoids Console.Out falling back to a lossy default encoding that turns the
        // arrow glyph and CJK text into '?'.
        var stdoutStream = Console.OpenStandardOutput();
        var stderrStream = Console.OpenStandardError();
        var stdoutLock = new object();
        var stderrLock = new object();

        void Write(Stream stream, object gate, string line)
        {
            var bytes = OemEncoding.GetBytes(line + Environment.NewLine);
            lock (gate)
            {
                stream.Write(bytes, 0, bytes.Length);
                stream.Flush();
            }
        }

        var stdout = Task.Run(async () =>
        {
            while (!process.HasExited || !process.StandardOutput.EndOfStream)
            {
                var line = await process.StandardOutput.ReadLineAsync().ConfigureAwait(false);
                if (line is not null)
                {
                    Write(stdoutStream, stdoutLock, line);
                }
            }
        });

        var stderr = Task.Run(async () =>
        {
            while (!process.HasExited || !process.StandardError.EndOfStream)
            {
                var line = await process.StandardError.ReadLineAsync().ConfigureAwait(false);
                if (line is not null)
                {
                    Write(stderrStream, stderrLock, line);
                }
            }
        });

        await Task.WhenAll(stdout, stderr).ConfigureAwait(false);
    }

    private static bool IsPwsh(string host)
    {
        var name = Path.GetFileNameWithoutExtension(host);
        return string.Equals(name, "pwsh", StringComparison.OrdinalIgnoreCase);
    }

    [DllImport("kernel32.dll")]
    private static extern uint GetOEMCP();

    private static Encoding ResolveOemEncoding()
    {
        try
        {
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            return Encoding.GetEncoding((int)GetOEMCP());
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or DllNotFoundException or EntryPointNotFoundException)
        {
            return Encoding.UTF8;
        }
    }

    private static string ResolvePowerShellHost()
    {
        return FindOnPath("pwsh.exe") ?? FindOnPath("powershell.exe") ?? "powershell.exe";
    }

    private static string? FindOnPath(string command)
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo
            {
                FileName = "where.exe",
                ArgumentList = { command },
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            });
            if (process is null)
            {
                return null;
            }

            var output = process.StandardOutput.ReadToEnd();
            process.WaitForExit(2000);
            return output
                .Split(Environment.NewLine, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .FirstOrDefault(File.Exists);
        }
        catch
        {
            return null;
        }
    }
}
