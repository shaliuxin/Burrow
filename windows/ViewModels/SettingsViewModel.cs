using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using BurrowWin.Localization;
using BurrowWin.Models;
using BurrowWin.Services;

namespace BurrowWin.ViewModels;

public sealed record LanguageOption(string Code, string Label);

public partial class SettingsViewModel : ViewModelBase
{
    private readonly IMoleEngineService _moleEngineService;
    private readonly IOperationHistoryService _operationHistoryService;
    private readonly ISystemTelemetryHistoryService _telemetryHistoryService;
    private readonly IApplicationSettingsService _settingsService;

    // A language change rebuilds the whole shell, so the freshly created
    // Settings page carries the "saved" confirmation on behalf of its predecessor.
    private static bool _showSavedNoticeOnNextLoad;

    public SettingsViewModel(
        IMoleEngineService moleEngineService,
        IOperationHistoryService operationHistoryService,
        ISystemTelemetryHistoryService telemetryHistoryService,
        IApplicationSettingsService settingsService)
    {
        _moleEngineService = moleEngineService;
        _operationHistoryService = operationHistoryService;
        _telemetryHistoryService = telemetryHistoryService;
        _settingsService = settingsService;
        if (_showSavedNoticeOnNextLoad)
        {
            _showSavedNoticeOnNextLoad = false;
            settingsStatus = Loc.T("Settings_SavedNotice");
        }

        BuildLanguageOptions();
        Refresh();
    }

    public ObservableCollection<OperationHistoryEntry> HistoryEntries { get; } = new();

    public ObservableCollection<LanguageOption> LanguageOptions { get; } = new();

    [ObservableProperty]
    private LanguageOption? selectedLanguageOption;

    [ObservableProperty]
    private string engineStatus = string.Empty;

    [ObservableProperty]
    private string enginePath = string.Empty;

    [ObservableProperty]
    private string engineKind = string.Empty;

    [ObservableProperty]
    private string mcpEndpoint = string.Empty;

    [ObservableProperty]
    private string mcpStdioCommand = "Assets\\Mcp\\burrow-mcp-stdio.exe";

    [ObservableProperty]
    private string engineInstallHint = Loc.T("Settings_EngineHint");

    [ObservableProperty]
    private string settingsPath = string.Empty;

    [ObservableProperty]
    private string telemetryHistoryPath = string.Empty;

    [ObservableProperty]
    private string activityHistoryPath = string.Empty;

    [ObservableProperty]
    private string historySummary = Loc.T("Settings_HistoryNotLoaded");

    [ObservableProperty]
    private string settingsStatus = Loc.T("Settings_NotSaved");

    [ObservableProperty]
    private string samplingIntervalSeconds = string.Empty;

    [ObservableProperty]
    private string historyRetentionDays = string.Empty;

    [ObservableProperty]
    private bool httpServerEnabled;

    [ObservableProperty]
    private string httpServerPort = string.Empty;

    [ObservableProperty]
    private bool trayIconEnabled;

    [ObservableProperty]
    private bool mcpDestructiveActionsEnabled;

    [ObservableProperty]
    private bool telemetryEnabled;

    [RelayCommand]
    public void Refresh()
    {
        var availability = _moleEngineService.GetAvailability();
        EngineStatus = availability.Message;
        EnginePath = availability.Path ?? Loc.T("Settings_NotResolved");
        EngineKind = LocLabels.EngineKindLabel(availability.Kind);

        SettingsPath = _settingsService.SettingsFilePath;
        TelemetryHistoryPath = _telemetryHistoryService.HistoryFilePath;
        ActivityHistoryPath = _operationHistoryService.HistoryFilePath;
        ApplySettings(_settingsService.Reload());
    }

    [RelayCommand]
    public async Task SaveSettingsAsync()
    {
        var current = _settingsService.Current;
        var settings = BurrowSettings.Normalize(new BurrowSettings
        {
            SamplingIntervalSeconds = ParseInt(SamplingIntervalSeconds, current.SamplingIntervalSeconds),
            HistoryRetentionDays = ParseInt(HistoryRetentionDays, current.HistoryRetentionDays),
            HttpServerEnabled = HttpServerEnabled,
            HttpServerPort = ParseInt(HttpServerPort, current.HttpServerPort),
            HttpServerAuthToken = current.HttpServerAuthToken,
            TrayIconEnabled = TrayIconEnabled,
            McpDestructiveActionsEnabled = McpDestructiveActionsEnabled,
            TelemetryEnabled = TelemetryEnabled,
            Language = SelectedLanguageOption?.Code ?? Loc.SystemCode
        });

        var saved = await _settingsService.SaveAsync(settings).ConfigureAwait(false);
        var requested = Loc.ParsePreference(saved.Language);
        if (requested != Loc.Preference)
        {
            // Raises Loc.LanguageChanged; the app shell rebuilds itself in the new language.
            _showSavedNoticeOnNextLoad = true;
            Loc.SetPreference(requested);
        }

        RunOnUiThread(() =>
        {
            ApplySettings(saved);
            SettingsStatus = Loc.T("Settings_SavedNotice");
        });
    }

    [RelayCommand]
    public async Task LoadHistoryAsync()
    {
        var entries = await _operationHistoryService.ReadRecentAsync(25).ConfigureAwait(false);
        RunOnUiThread(() =>
        {
            HistoryEntries.Clear();
            foreach (var entry in entries)
            {
                HistoryEntries.Add(entry);
            }

            HistorySummary = entries.Count == 0 ? Loc.T("Settings_NoHistoryEntries") : Loc.F("Settings_LoadedEntries", entries.Count);
        });
    }

    private void BuildLanguageOptions()
    {
        var systemName = Loc.ResolveEffective(AppLanguage.System) == Loc.ChineseCode
            ? Loc.T("Lang_SystemName_zh")
            : Loc.T("Lang_SystemName_en");

        LanguageOptions.Clear();
        LanguageOptions.Add(new LanguageOption(Loc.SystemCode, Loc.F("Lang_FollowSystem", systemName)));
        LanguageOptions.Add(new LanguageOption(Loc.ChineseCode, Loc.T("Lang_Chinese")));
        LanguageOptions.Add(new LanguageOption(Loc.EnglishCode, Loc.T("Lang_English")));
    }

    private void ApplySettings(BurrowSettings settings)
    {
        SamplingIntervalSeconds = settings.SamplingIntervalSeconds.ToString();
        HistoryRetentionDays = settings.HistoryRetentionDays.ToString();
        HttpServerEnabled = settings.HttpServerEnabled;
        HttpServerPort = settings.HttpServerPort.ToString();
        TrayIconEnabled = settings.TrayIconEnabled;
        McpDestructiveActionsEnabled = settings.McpDestructiveActionsEnabled;
        TelemetryEnabled = settings.TelemetryEnabled;
        McpEndpoint = settings.HttpServerEnabled
            ? Loc.F("Settings_McpEndpointEnabled", settings.HttpServerPort)
            : Loc.F("Settings_McpEndpointDisabled", settings.HttpServerPort);

        var code = Loc.ToCode(Loc.ParsePreference(settings.Language));
        SelectedLanguageOption = LanguageOptions.FirstOrDefault(option =>
            string.Equals(option.Code, code, StringComparison.OrdinalIgnoreCase)) ?? LanguageOptions[0];
    }

    private static int ParseInt(string value, int fallback)
    {
        return int.TryParse(value, out var parsed) ? parsed : fallback;
    }
}
