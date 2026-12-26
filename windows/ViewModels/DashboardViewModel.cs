using System.Collections.ObjectModel;
using System.Globalization;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Microsoft.UI.Xaml.Media;
using Windows.Foundation;
using BurrowWin.Models;
using BurrowWin.Services;
using BurrowWin.Localization;

namespace BurrowWin.ViewModels;

public partial class DashboardViewModel : ViewModelBase
{
    private const int CpuBarCount = 34;
    private const int NetworkPointCount = 48;
    private const double ChartWidth = 100;
    private const double ChartHeight = 100;
    private const double ChartPadding = 8;
    private const double NetworkChartWidth = 520;
    private const double NetworkChartHeight = 80;
    private const double NetworkChartTopPadding = 10;
    private const double NetworkChartBottomPadding = 12;
    private readonly IMoleEngineService _moleEngineService;
    private readonly ISystemTelemetrySamplerService _telemetrySamplerService;
    private readonly ISystemTelemetryHistoryService _systemTelemetryHistoryService;
    private readonly IOperationHistoryService _operationHistoryService;

    public DashboardViewModel(
        IMoleEngineService moleEngineService,
        ISystemTelemetrySamplerService telemetrySamplerService,
        ISystemTelemetryHistoryService systemTelemetryHistoryService,
        IOperationHistoryService operationHistoryService)
    {
        _moleEngineService = moleEngineService;
        _telemetrySamplerService = telemetrySamplerService;
        _systemTelemetryHistoryService = systemTelemetryHistoryService;
        _operationHistoryService = operationHistoryService;
        TelemetryHistoryPath = _systemTelemetryHistoryService.HistoryFilePath;
    }

    public ObservableCollection<string> OutputLines { get; } = new();

    public ObservableCollection<DashboardBarSample> CpuBars { get; } = new();

    public ObservableCollection<ProcessTelemetry> TopProcesses { get; } = new();

    public ObservableCollection<OperationHistoryEntry> RecentActivity { get; } = new();

    [ObservableProperty]
    private string engineStatus = Loc.T("Dash_NotChecked");

    [ObservableProperty]
    private string enginePath = string.Empty;

    [ObservableProperty]
    private string engineKindText = Loc.T("Dash_Mole");

    [ObservableProperty]
    private bool isBusy;

    [ObservableProperty]
    private bool isEngineAvailable;

    [ObservableProperty]
    private string statusContract = Loc.T("Dash_WaitingEngine");

    [ObservableProperty]
    private double cpuUsagePercent;

    [ObservableProperty]
    private double memoryUsagePercent;

    [ObservableProperty]
    private string memorySummary = Loc.T("Dash_NotSampled");

    [ObservableProperty]
    private double diskUsagePercent;

    [ObservableProperty]
    private string diskSummary = Loc.T("Dash_NotSampled");

    [ObservableProperty]
    private string networkSummary = Loc.T("Dash_NotSampled");

    [ObservableProperty]
    private string gpuStatus = Loc.T("Dash_NotSampled");

    [ObservableProperty]
    private string capturedAt = string.Empty;

    [ObservableProperty]
    private string telemetryHistorySummary = Loc.T("Dash_NoTelemetryHistory");

    [ObservableProperty]
    private string telemetryHistoryPath = string.Empty;

    [ObservableProperty]
    private string activitySummary = Loc.T("Dash_NoRecentActivity");

    [ObservableProperty]
    private string deviceSummary = "Windows";

    [ObservableProperty]
    private string healthFooter = Loc.T("Dash_HealthFooterPlaceholder");

    [ObservableProperty]
    private string cpuCoresBadge = Loc.F("Dash_Cores", Environment.ProcessorCount);

    [ObservableProperty]
    private string cpuFooter = Loc.T("Dash_CpuFooterPlaceholder");

    [ObservableProperty]
    private string memoryStateBadge = Loc.T("Dash_MemoryNormal");

    [ObservableProperty]
    private string diskTotalBadge = "-";

    [ObservableProperty]
    private string diskFreeAmountText = "-";

    [ObservableProperty]
    private string diskFreeUnitText = Loc.T("Dash_Free");

    [ObservableProperty]
    private string diskFooter = Loc.T("Dash_NotSampled");

    [ObservableProperty]
    private string networkRateText = "-";

    [ObservableProperty]
    private string networkRateValueText = "-";

    [ObservableProperty]
    private string networkRateUnitText = "KB/s";

    [ObservableProperty]
    private string networkFooter = Loc.T("Dash_NotSampled");

    [ObservableProperty]
    private string networkBadge = "HTTP";

    [ObservableProperty]
    private string networkAdapterText = Loc.T("Dash_NetworkUnavailable");

    [ObservableProperty]
    private string gpuMetricText = "-";

    [ObservableProperty]
    private string gpuFooter = Loc.T("Dash_GpuEngine");

    [ObservableProperty]
    private string batteryMetricText = "-";

    [ObservableProperty]
    private string batteryStateText = Loc.T("Dash_UnavailableLower");

    [ObservableProperty]
    private string batteryFooter = Loc.T("Dash_BatteryDesktop");

    [ObservableProperty]
    private string batteryBadge = Loc.T("Dash_BatteryBadgeGood");

    [ObservableProperty]
    private string batteryHealthBadge = Loc.T("Dash_BatteryBadgeUnavailable");

    [ObservableProperty]
    private string batteryPercentText = "-";

    [ObservableProperty]
    private string fanMetricText = "-";

    [ObservableProperty]
    private string fanBadge = Loc.T("Dash_FanBadge");

    [ObservableProperty]
    private string fanFooter = Loc.T("Dash_FanUnavailable");

    [ObservableProperty]
    private HistoryChartSeries fanStatusChart = HistoryChartSeries.Empty("0 RPM", Loc.F("Chart_AvgFormat", "0 RPM"));

    [ObservableProperty]
    private string topProcessesTitle = Loc.F("Dash_TopProcessesTitle", 0);

    [ObservableProperty]
    private HistoryChartSeries memoryStatusChart = HistoryChartSeries.Empty("0%", Loc.F("Chart_AvgFormat", "0%"));

    [ObservableProperty]
    private HistoryChartSeries networkStatusChart = HistoryChartSeries.Empty("0 B/s", Loc.F("Chart_AvgFormat", "0 B/s"));

    [ObservableProperty]
    private HistoryChartSeries networkDownloadChart = HistoryChartSeries.Empty("0 B/s", Loc.F("Chart_AvgFormat", "0 B/s"));

    [ObservableProperty]
    private HistoryChartSeries networkUploadChart = HistoryChartSeries.Empty("0 B/s", Loc.F("Chart_AvgFormat", "0 B/s"));

    [ObservableProperty]
    private HistoryChartSeries gpuStatusChart = HistoryChartSeries.Empty("0%", Loc.F("Chart_AvgFormat", "0%"));

    public string McpSurfaceSummary => $"HTTP 127.0.0.1:{LocalMcpServerService.DefaultPort} | STDIO Assets\\Mcp\\burrow-mcp-stdio.exe";

    public string CpuUsageText => SystemTelemetryFormatter.Percent(CpuUsagePercent);

    public string MemoryUsageText => SystemTelemetryFormatter.Percent(MemoryUsagePercent);

    public string DiskUsageText => SystemTelemetryFormatter.Percent(DiskUsagePercent);

    public string OutputText => string.Join(Environment.NewLine, OutputLines);

    public double HealthScoreValue => Math.Clamp(100 - Math.Round(Math.Max(DiskUsagePercent, Math.Max(MemoryUsagePercent, CpuUsagePercent)) / 2), 0, 100);

    public string HealthScore => HealthScoreValue.ToString("0", CultureInfo.InvariantCulture);

    public string HealthStatusText => DiskUsagePercent > 90 || MemoryUsagePercent > 90 ? Loc.T("Dash_HealthWatch") : Loc.T("Dash_HealthGood");

    public string HealthReason => DiskUsagePercent > 90 ? Loc.T("Dash_ReasonDiskAlmostFull") : Loc.T("Dash_ReasonSystemReady");

    [RelayCommand]
    public async Task RefreshAsync()
    {
        IsBusy = true;
        OutputLines.Clear();
        OnPropertyChanged(nameof(OutputText));

        try
        {
            await RefreshTelemetryAsync();

            var availability = _moleEngineService.GetAvailability();
            IsEngineAvailable = availability.IsAvailable;
            EngineStatus = availability.Message;
            EnginePath = availability.Path ?? string.Empty;
            EngineKindText = availability.IsAvailable ? LocLabels.EngineKindLabel(availability.Kind) : Loc.T("Dash_MoleMissingKind");

            if (!availability.IsAvailable)
            {
                StatusContract = Loc.T("Dash_MoleMissing");
                AppendOutput(availability.Message);
                return;
            }

            var version = await _moleEngineService.ExecuteCommandAsync("--version", AppendOutput);
            if (version.Succeeded)
            {
                StatusContract = Loc.T("Dash_StatusAvailable");
            }
            else
            {
                StatusContract = Loc.T("Dash_VersionCheckFailed");
                AppendOutput(version.StandardError);
            }
        }
        finally
        {
            IsBusy = false;
        }
    }

    partial void OnCpuUsagePercentChanged(double value)
    {
        OnPropertyChanged(nameof(CpuUsageText));
        OnPropertyChanged(nameof(HealthScoreValue));
        OnPropertyChanged(nameof(HealthScore));
        OnPropertyChanged(nameof(HealthStatusText));
        OnPropertyChanged(nameof(HealthReason));
    }

    partial void OnMemoryUsagePercentChanged(double value)
    {
        OnPropertyChanged(nameof(MemoryUsageText));
        OnPropertyChanged(nameof(HealthScoreValue));
        OnPropertyChanged(nameof(HealthScore));
        OnPropertyChanged(nameof(HealthStatusText));
        OnPropertyChanged(nameof(HealthReason));
    }

    partial void OnDiskUsagePercentChanged(double value)
    {
        OnPropertyChanged(nameof(DiskUsageText));
        OnPropertyChanged(nameof(HealthScoreValue));
        OnPropertyChanged(nameof(HealthScore));
        OnPropertyChanged(nameof(HealthStatusText));
        OnPropertyChanged(nameof(HealthReason));
    }

    private async Task RefreshTelemetryAsync()
    {
        var snapshot = await _telemetrySamplerService.SampleNowAsync();

        IReadOnlyList<SystemTelemetrySnapshot> recentSnapshots = [];
        IReadOnlyList<OperationHistoryEntry> recentActivity = [];
        try
        {
            recentSnapshots = await _systemTelemetryHistoryService.ReadRecentAsync(Math.Max(CpuBarCount, NetworkPointCount));
            recentActivity = await _operationHistoryService.ReadRecentAsync(5);
        }
        catch (IOException)
        {
            // History files can be briefly held by an external process; render the fresh
            // snapshot without charts rather than crashing the async void refresh tick.
        }

        RunOnUiThread(() =>
        {
            CpuUsagePercent = snapshot.CpuUsagePercent;
            MemoryUsagePercent = snapshot.MemoryUsagePercent;
            MemorySummary = SystemTelemetryFormatter.MemorySummary(snapshot);
            DiskUsagePercent = snapshot.DiskUsagePercent;
            DiskSummary = SystemTelemetryFormatter.DiskSummary(snapshot);
            DiskFooter = Loc.F("Dash_DiskFooter", DiskUsageText, DiskSummary);
            NetworkSummary = Loc.F(
                "Dash_NetworkSummary",
                SystemTelemetryFormatter.Rate(snapshot.NetworkReceivedBytesPerSecond),
                SystemTelemetryFormatter.Rate(snapshot.NetworkSentBytesPerSecond));
            NetworkRateText = SystemTelemetryFormatter.Rate(snapshot.NetworkReceivedBytesPerSecond + snapshot.NetworkSentBytesPerSecond);
            (NetworkRateValueText, NetworkRateUnitText) = SplitRateText(NetworkRateText);
            NetworkAdapterText = BuildNetworkEndpointText(snapshot);
            NetworkFooter =
                $"↓ {SystemTelemetryFormatter.Rate(snapshot.NetworkReceivedBytesPerSecond)}  ↑ {SystemTelemetryFormatter.Rate(snapshot.NetworkSentBytesPerSecond)} · {NetworkAdapterText}";
            GpuStatus = SystemTelemetryFormatter.GpuMetric(snapshot);
            GpuMetricText = GpuStatus;
            GpuFooter = snapshot.IsGpuAvailable
                ? Loc.T("Dash_GpuEngine")
                : LocLabels.GpuReasonLabel(snapshot.GpuUnavailableReason ?? Loc.T("Dash_GpuTelemetryUnavailable"));
            CapturedAt = snapshot.CapturedAt.ToString("HH:mm:ss", CultureInfo.InvariantCulture);
            CpuFooter = Loc.F(
                "Dash_CpuFooter",
                (snapshot.CpuUsagePercent / 100 * Environment.ProcessorCount).ToString("0.00", CultureInfo.InvariantCulture),
                snapshot.TopProcesses.Count);
            CpuCoresBadge = Loc.F("Dash_Cores", Environment.ProcessorCount);
            DeviceSummary = Loc.F("Dash_DeviceSummary", SystemTelemetryFormatter.Bytes(snapshot.MemoryTotalBytes));
            HealthFooter = BuildUptimeText(snapshot.CapturedAt);
            MemoryStateBadge = snapshot.MemoryUsagePercent >= 85 ? Loc.T("Dash_MemoryHigh") : Loc.T("Dash_MemoryNormal");
            DiskTotalBadge = SystemTelemetryFormatter.Bytes(snapshot.DiskTotalBytes);
            SetDiskFreeText(snapshot);
            SetBatteryText(snapshot);
            FanMetricText = "-";
            FanBadge = Loc.T("Dash_FanBadge");
            FanFooter = Loc.T("Dash_FanUnavailable");

            TopProcesses.Clear();
            foreach (var process in snapshot.TopProcesses.Take(8))
            {
                TopProcesses.Add(process);
            }
            TopProcessesTitle = Loc.F("Dash_TopProcessesTitle", TopProcesses.Count);

            var chartSamples = BuildStatusSamples(recentSnapshots, snapshot);
            RebuildCpuBars(chartSamples);
            MemoryStatusChart = BuildChart(chartSamples, sample => sample.MemoryUsagePercent, 100, SystemTelemetryFormatter.Percent);
            (NetworkDownloadChart, NetworkUploadChart) = BuildNetworkCharts(chartSamples);
            NetworkStatusChart = NetworkDownloadChart;
            GpuStatusChart = BuildGpuChart(chartSamples);
            FanStatusChart = HistoryChartSeries.Empty("0 RPM", Loc.F("Chart_AvgFormat", "0 RPM"));

            TelemetryHistorySummary = BuildTelemetryHistorySummary(recentSnapshots);
            ActivitySummary = BuildActivitySummary(recentActivity);

            RecentActivity.Clear();
            foreach (var entry in recentActivity)
            {
                RecentActivity.Add(entry);
            }
        });
    }

    private void SetDiskFreeText(SystemTelemetrySnapshot snapshot)
    {
        var freeBytes = Math.Max(0, snapshot.DiskTotalBytes - snapshot.DiskUsedBytes);
        var formatted = SystemTelemetryFormatter.Bytes(freeBytes).Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        DiskFreeAmountText = formatted.Length > 0 ? formatted[0] : "-";
        DiskFreeUnitText = formatted.Length > 1 ? Loc.F("Dash_FreeFormat", formatted[1]) : Loc.T("Dash_Free");
    }

    private void SetBatteryText(SystemTelemetrySnapshot snapshot)
    {
        if (!snapshot.HasBattery || !snapshot.BatteryChargePercent.HasValue)
        {
            BatteryMetricText = "-";
            BatteryStateText = Loc.T("Dash_UnavailableLower");
            BatteryFooter = Loc.T("Dash_BatteryDesktop");
            BatteryBadge = Loc.T("Dash_BatteryBadgeGood");
            BatteryHealthBadge = "Unavailable";
            BatteryPercentText = "-";
            return;
        }

        var percent = Math.Clamp(snapshot.BatteryChargePercent.Value, 0, 100);
        BatteryMetricText = percent.ToString("0", CultureInfo.InvariantCulture);
        BatteryStateText = LocLabels.BatteryStatusLabel(snapshot.BatteryStatusText);
        BatteryFooter = BuildBatteryFooter(snapshot);
        BatteryBadge = LocLabels.BatteryHealthLabel(snapshot.BatteryHealthText);
        BatteryHealthBadge = LocLabels.BatteryHealthLabel(snapshot.BatteryHealthText);
        BatteryPercentText = string.Create(CultureInfo.InvariantCulture, $"{percent:0}%");
    }

    private static string BuildBatteryFooter(SystemTelemetrySnapshot snapshot)
    {
        var parts = new List<string>();
        if (snapshot.BatteryEstimatedSecondsRemaining is > 0)
        {
            parts.Add(Loc.F("Dash_BatteryLeft", FormatBatteryDuration(snapshot.BatteryEstimatedSecondsRemaining.Value)));
        }

        parts.Add(Loc.F("Dash_BatteryCharge", Math.Clamp(snapshot.BatteryChargePercent ?? 0, 0, 100).ToString("0", CultureInfo.InvariantCulture)));
        parts.Add(LocLabels.BatteryStatusLabel(snapshot.BatteryStatusText));
        return string.Join(" - ", parts);
    }

    private static string FormatBatteryDuration(int seconds)
    {
        var duration = TimeSpan.FromSeconds(seconds);
        if (duration.TotalHours >= 1)
        {
            return $"{(int)duration.TotalHours}:{duration.Minutes:00}";
        }

        return Loc.F("Dash_BatteryMinutes", duration.Minutes.ToString("0", System.Globalization.CultureInfo.InvariantCulture));
    }

    private void RebuildCpuBars(IReadOnlyList<SystemTelemetrySnapshot> samples)
    {
        var values = BuildPaddedValues(samples, sample => sample.CpuUsagePercent, CpuBarCount);
        CpuBars.Clear();
        foreach (var value in values)
        {
            CpuBars.Add(new DashboardBarSample(10 + (Math.Clamp(value, 0, 100) / 100 * 48)));
        }
    }

    private static IReadOnlyList<SystemTelemetrySnapshot> BuildStatusSamples(
        IReadOnlyList<SystemTelemetrySnapshot> recentSnapshots,
        SystemTelemetrySnapshot latestSnapshot)
    {
        return recentSnapshots
            .Append(latestSnapshot)
            .GroupBy(sample => sample.CapturedAt)
            .Select(group => group.First())
            .OrderBy(sample => sample.CapturedAt)
            .TakeLast(Math.Max(CpuBarCount, NetworkPointCount))
            .ToArray();
    }

    private static HistoryChartSeries BuildChart(
        IReadOnlyList<SystemTelemetrySnapshot> samples,
        Func<SystemTelemetrySnapshot, double> selector,
        double? fixedMaximum,
        Func<double, string> formatter,
        int pointCount = 12)
    {
        var values = BuildPaddedValues(samples, selector, pointCount);
        var maximum = fixedMaximum ?? Math.Max(1, values.Max() * 1.15);
        return BuildChartFromValues(values, maximum, formatter);
    }

    private static (HistoryChartSeries Download, HistoryChartSeries Upload) BuildNetworkCharts(IReadOnlyList<SystemTelemetrySnapshot> samples)
    {
        var downloadValues = BuildPaddedValues(
            samples,
            sample => sample.NetworkReceivedBytesPerSecond,
            NetworkPointCount);
        var uploadValues = BuildPaddedValues(
            samples,
            sample => sample.NetworkSentBytesPerSecond,
            NetworkPointCount);
        var maximum = Math.Max(downloadValues.Max(), uploadValues.Max());
        maximum = Math.Max(1, maximum * 1.85);

        return (
            BuildChartFromValues(
                downloadValues,
                maximum,
                SystemTelemetryFormatter.Rate,
                NetworkChartWidth,
                NetworkChartHeight,
                NetworkChartTopPadding,
                NetworkChartBottomPadding),
            BuildChartFromValues(
                uploadValues,
                maximum,
                SystemTelemetryFormatter.Rate,
                NetworkChartWidth,
                NetworkChartHeight,
                NetworkChartTopPadding,
                NetworkChartBottomPadding));
    }

    private static HistoryChartSeries BuildChartFromValues(
        IReadOnlyList<double> values,
        double maximum,
        Func<double, string> formatter,
        double chartWidth = ChartWidth,
        double chartHeight = ChartHeight,
        double chartTopPadding = ChartPadding,
        double chartBottomPadding = ChartPadding)
    {
        if (values.Count == 0)
        {
            return HistoryChartSeries.Empty(formatter(0), Loc.F("Chart_AvgFormat", formatter(0)));
        }

        if (maximum <= 0)
        {
            maximum = 1;
        }

        var xStep = values.Count == 1 ? 0 : chartWidth / (values.Count - 1);
        var usableHeight = Math.Max(1, chartHeight - chartTopPadding - chartBottomPadding);
        var points = new PointCollection();
        for (var index = 0; index < values.Count; index++)
        {
            var value = Math.Clamp(values[index], 0, maximum);
            var x = values.Count == 1 ? chartWidth / 2 : index * xStep;
            var y = chartHeight - chartBottomPadding - (value / maximum * usableHeight);
            points.Add(new Point(x, y));
        }

        return new HistoryChartSeries(formatter(values[^1]), Loc.F("Chart_AvgFormat", formatter(values.Average())), points);
    }

    private static string BuildNetworkEndpointText(SystemTelemetrySnapshot snapshot)
    {
        var interfaceName = string.IsNullOrWhiteSpace(snapshot.NetworkInterfaceName)
            ? Loc.T("Dash_Network")
            : snapshot.NetworkInterfaceName.Trim();
        var address = string.IsNullOrWhiteSpace(snapshot.NetworkIPv4Address)
            ? Loc.T("Dash_UnavailableLower")
            : snapshot.NetworkIPv4Address.Trim();

        return $"{interfaceName} · {address}";
    }

    private static (string Value, string Unit) SplitRateText(string rateText)
    {
        var parts = rateText.Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0)
        {
            return ("-", "KB/s");
        }

        return parts.Length == 1 ? (parts[0], string.Empty) : (parts[0], parts[1]);
    }

    private static IReadOnlyList<double> BuildPaddedValues(
        IReadOnlyList<SystemTelemetrySnapshot> samples,
        Func<SystemTelemetrySnapshot, double> selector,
        int count)
    {
        var values = samples
            .OrderBy(sample => sample.CapturedAt)
            .TakeLast(count)
            .Select(sample => Math.Max(0, selector(sample)))
            .ToList();

        if (values.Count == 0)
        {
            return Enumerable.Repeat(0d, count).ToArray();
        }

        while (values.Count < count)
        {
            values.Insert(0, values[0]);
        }

        return values;
    }

    private static HistoryChartSeries BuildGpuChart(IReadOnlyList<SystemTelemetrySnapshot> samples)
    {
        var ordered = samples
            .OrderBy(sample => sample.CapturedAt)
            .TakeLast(12)
            .ToArray();
        var values = ordered
            .Select(sample => sample.EffectiveGpuUsagePercent)
            .Where(value => value.HasValue)
            .Select(value => value!.Value)
            .ToArray();

        if (values.Length == 0)
        {
            return HistoryChartSeries.Empty(Loc.T("Common_Unavailable"), Loc.T("Chart_AvgUnavailable"));
        }

        var chart = BuildChartFromValues(values, 100, SystemTelemetryFormatter.Percent);
        var latestText = ordered[^1].EffectiveGpuUsagePercent is { } latest
            ? SystemTelemetryFormatter.Percent(latest)
            : Loc.T("Common_Unavailable");
        return new HistoryChartSeries(latestText, chart.AverageText, chart.Points);
    }

    private static string BuildUptimeText(DateTimeOffset capturedAt)
    {
        var uptime = TimeSpan.FromMilliseconds(Environment.TickCount64);
        var since = capturedAt - uptime;
        return Loc.F(
            "Dash_Uptime",
            (int)uptime.TotalDays,
            uptime.Hours,
            since.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
    }

    private static string BuildTelemetryHistorySummary(IReadOnlyList<SystemTelemetrySnapshot> snapshots)
    {
        if (snapshots.Count == 0)
        {
            return Loc.T("Dash_NoTelemetryHistory");
        }

        var averageCpu = snapshots.Average(snapshot => snapshot.CpuUsagePercent);
        var averageMemory = snapshots.Average(snapshot => snapshot.MemoryUsagePercent);
        return Loc.F(
            "Dash_TelemetrySummary",
            snapshots.Count,
            averageCpu.ToString("0.0", CultureInfo.InvariantCulture),
            averageMemory.ToString("0.0", CultureInfo.InvariantCulture));
    }

    private static string BuildActivitySummary(IReadOnlyList<OperationHistoryEntry> entries)
    {
        if (entries.Count == 0)
        {
            return Loc.T("Dash_NoRecentActivity");
        }

        var succeeded = entries.Count(entry => entry.Succeeded);
        return Loc.F("Dash_ActivitySummary", entries.Count, succeeded);
    }

    private void AppendOutput(string line)
    {
        RunOnUiThread(() =>
        {
            OutputLines.Add(line);
            OnPropertyChanged(nameof(OutputText));
        });
    }
}
