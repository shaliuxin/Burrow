using System.Globalization;
using BurrowWin.Localization;
using BurrowWin.Models;

namespace BurrowWin.Services;

public static class TrayIconTextFormatter
{
    private const int NotifyIconTextLimit = 63;

    public static string BuildTooltip(SystemTelemetrySnapshot? snapshot)
    {
        if (snapshot is null)
        {
            return Loc.T("Tray_WarmingUp");
        }

        var text = Loc.F(
            "Tray_Tooltip",
            snapshot.CpuUsagePercent.ToString("0", CultureInfo.InvariantCulture),
            snapshot.MemoryUsagePercent.ToString("0", CultureInfo.InvariantCulture));
        return text.Length <= NotifyIconTextLimit ? text : text[..NotifyIconTextLimit];
    }

    public static string BuildHealthLine(SystemTelemetrySnapshot? snapshot)
    {
        if (snapshot is null)
        {
            return Loc.T("Tray_HealthPending");
        }

        var pressure = Math.Max(snapshot.CpuUsagePercent, Math.Max(snapshot.MemoryUsagePercent, snapshot.DiskUsagePercent));
        var score = Math.Clamp(100 - (int)Math.Round(pressure / 2), 0, 100);
        return Loc.F("Tray_HealthLine", score, LocLabels.HealthLabel(score));
    }

    public static string BuildResourceLine(SystemTelemetrySnapshot? snapshot)
    {
        if (snapshot is null)
        {
            return Loc.T("Tray_NoResourceData");
        }

        return Loc.F(
            "Tray_ResourceLine",
            snapshot.CpuUsagePercent.ToString("0", CultureInfo.InvariantCulture),
            snapshot.MemoryUsagePercent.ToString("0", CultureInfo.InvariantCulture),
            snapshot.DiskUsagePercent.ToString("0", CultureInfo.InvariantCulture));
    }

    public static string BuildNetworkLine(SystemTelemetrySnapshot? snapshot)
    {
        if (snapshot is null)
        {
            return Loc.T("Tray_NetworkNone");
        }

        var received = SystemTelemetryFormatter.Rate(snapshot.NetworkReceivedBytesPerSecond);
        var sent = SystemTelemetryFormatter.Rate(snapshot.NetworkSentBytesPerSecond);
        return Loc.F("Tray_NetworkLine", received, sent);
    }

    public static string BuildSampleLine(SystemTelemetrySnapshot? snapshot)
    {
        if (snapshot is null)
        {
            return Loc.T("Hud_NoSample");
        }

        return Loc.F("Tray_LatestSample", snapshot.CapturedAt.ToLocalTime().ToString("HH:mm:ss"));
    }
}
