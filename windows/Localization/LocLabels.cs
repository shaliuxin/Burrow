using BurrowWin.Models;

namespace BurrowWin.Localization;

/// <summary>
/// Helpers that map enum values and canonical English tokens (persisted in
/// settings/history or compared internally) to localized display labels.
/// </summary>
public static class LocLabels
{
    public static string OutcomeLabel(DeletionBatchOutcome outcome)
    {
        return Loc.TOr($"Outcome_{outcome}", outcome.ToString());
    }

    public static string StatusLabel(SafeDeletionStatus status)
    {
        return Loc.TOr($"Status_{status}", status.ToString());
    }

    public static string EngineKindLabel(MoleEngineKind kind)
    {
        return Loc.TOr($"Kind_{kind}", kind.ToString());
    }

    public static string SourceLabel(string source)
    {
        return Loc.TOr($"Source_{source}", source);
    }

    public static string LeftoverCategoryLabel(string category)
    {
        var key = category switch
        {
            "Install location" => "LeftoverCategory_InstallLocation",
            "Local app data" => "LeftoverCategory_LocalAppData",
            "Roaming app data" => "LeftoverCategory_RoamingAppData",
            "Program data" => "LeftoverCategory_ProgramData",
            "Publisher local data" => "LeftoverCategory_PublisherLocalData",
            "Publisher roaming data" => "LeftoverCategory_PublisherRoamingData",
            _ => null
        };
        return key is null ? category : Loc.TOr(key, category);
    }

    public static string InstallerKindLabel(string kind)
    {
        var key = kind switch
        {
            "MSI installer" => "InstallerKind_Msi",
            "Windows installer" => "InstallerKind_Exe",
            "Disk image" => "InstallerKind_Iso",
            "Archive" => "InstallerKind_Archive",
            _ => null
        };
        return key is null ? kind : Loc.TOr(key, kind);
    }

    public static string BatteryStatusLabel(string status)
    {
        return Loc.TOr($"BatteryStatus_{status}", status);
    }

    public static string BatteryHealthLabel(string health)
    {
        return Loc.TOr($"BatteryHealth_{health}", health);
    }

    public static string HealthLabel(int score)
    {
        return score >= 80 ? Loc.T("Dash_HealthGood")
            : score >= 60 ? Loc.T("Dash_HealthWatch")
            : Loc.T("Dash_HealthBusy");
    }

    public static string OperationLabel(string operation)
    {
        return Loc.TOr($"Hist_Op_{operation}", operation);
    }

    public static string GpuReasonLabel(string reason)
    {
        if (reason.StartsWith("GPU performance counters are inaccessible (", StringComparison.Ordinal))
        {
            var start = reason.IndexOf('(');
            var end = reason.LastIndexOf(')');
            if (start > 0 && end > start)
            {
                return Loc.F("GpuReason_Inaccessible", reason[(start + 1)..end]);
            }
        }

        var key = reason switch
        {
            "GPU telemetry has not been sampled." => "GpuReason_NotSampled",
            "GPU performance counters are waiting for a second sample." => "GpuReason_Waiting",
            "GPU performance-counter instances could not be read." => "GpuReason_CannotRead",
            "No 3D GPU performance-counter instances are available." => "GpuReason_NoInstances",
            _ => null
        };
        return key is null ? reason : Loc.TOr(key, reason);
    }
}
