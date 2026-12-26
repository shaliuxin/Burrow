using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using BurrowWin.Models;
using BurrowWin.Services;
using BurrowWin.Localization;

namespace BurrowWin.ViewModels;

public partial class UninstallViewModel : ViewModelBase
{
    private const string AppsTabUninstall = "uninstall";
    private const string AppsTabUpdates = "updates";
    private const string AppsTabStartup = "startup";

    private readonly IMoleEngineService _moleEngineService;
    private readonly IInstalledApplicationService _installedApplicationService;
    private readonly List<InstalledApplication> _allApplications = [];
    private CancellationTokenSource? _operationCancellation;

    public UninstallViewModel(
        IMoleEngineService moleEngineService,
        IInstalledApplicationService installedApplicationService)
    {
        _moleEngineService = moleEngineService;
        _installedApplicationService = installedApplicationService;
    }

    public ObservableCollection<ApplicationRowViewModel> Applications { get; } = new();

    public ObservableCollection<LeftoverCandidate> Leftovers { get; } = new();

    public ObservableCollection<string> OutputLines { get; } = new();

    [ObservableProperty]
    private string summary = Loc.T("Apps_LoadToStart");

    [ObservableProperty]
    private bool isBusy;

    [ObservableProperty]
    private string searchQuery = string.Empty;

    [ObservableProperty]
    private string sortKey = "size";

    [ObservableProperty]
    private bool sortDescending = true;

    [ObservableProperty]
    private InstalledApplication? selectedApplication;

    [ObservableProperty]
    private ApplicationRowViewModel? selectedApplicationRow;

    [ObservableProperty]
    private string leftoverSummary = Loc.T("Apps_NoAppSelected");

    [ObservableProperty]
    private string appsTab = AppsTabUninstall;

    [ObservableProperty]
    private string currentTarget = Loc.T("Apps_CurrentTargetNone");

    [ObservableProperty]
    private int progressValue;

    [ObservableProperty]
    private int progressMaximum = 100;

    [ObservableProperty]
    private bool isProgressIndeterminate;

    public string OutputText => string.Join(Environment.NewLine, OutputLines);

    public bool CanPreviewLeftovers => SelectedApplication is not null && !IsBusy;

    public bool CanLaunchUninstaller =>
        SelectedApplication is not null &&
        !string.IsNullOrWhiteSpace(SelectedApplication.UninstallString) &&
        !IsBusy;

    public bool CanRemoveSelectedLeftovers => Leftovers.Any(leftover => leftover.IsSelected) && !IsBusy;

    public bool CanCancel => IsBusy && _operationCancellation is not null;

    public string SortSummary => Loc.F(
        "Apps_SortSummary",
        SortKeyLabel(SortKey),
        Loc.T(SortDescending ? "Apps_SortDesc" : "Apps_SortAsc"));

    private static string SortKeyLabel(string key) => key switch
    {
        "name" => Loc.T("Apps_Name"),
        "source" => Loc.T("Apps_Source"),
        _ => Loc.T("Apps_Size")
    };

    public string AppsCountText => Loc.F("Apps_CountApps", Applications.Count);

    public string LoadedCountText => _allApplications.Count == 0
        ? Loc.T("Apps_LoadInstalled")
        : Loc.F("Apps_LoadedCount", _allApplications.Count);

    public bool IsUninstallTab => string.Equals(AppsTab, AppsTabUninstall, StringComparison.OrdinalIgnoreCase);

    public bool IsUpdatesTab => string.Equals(AppsTab, AppsTabUpdates, StringComparison.OrdinalIgnoreCase);

    public bool IsStartupTab => string.Equals(AppsTab, AppsTabStartup, StringComparison.OrdinalIgnoreCase);

    public bool HasSelectedApplication => SelectedApplication is not null;

    public bool HasLeftovers => Leftovers.Count > 0;

    public string LeftoverSelectionText => Leftovers.Count == 0
        ? Loc.T("Apps_LeftoverSelZero")
        : Loc.F("Apps_LeftoverSelFormat", Leftovers.Count(leftover => leftover.IsSelected), Leftovers.Count);

    public string UpdatesSummary => Loc.T("Apps_UpdatesSummary");

    public string StartupSummary => Loc.T("Apps_StartupSummary");

    [RelayCommand]
    public async Task LoadAsync()
    {
        IsBusy = true;
        Summary = Loc.T("Apps_Loading");
        OutputLines.Clear();
        Leftovers.Clear();
        OnPropertyChanged(nameof(OutputText));

        try
        {
            var apps = await _installedApplicationService.GetInstalledApplicationsAsync();
            RunOnUiThread(() =>
            {
                _allApplications.Clear();
                _allApplications.AddRange(apps);
                ApplyFilter();
                Summary = Loc.F("Apps_LoadedCount", _allApplications.Count);
                OnPropertyChanged(nameof(LoadedCountText));
            });
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Summary = ex.Message;
            AppendOutput(ex.Message);
        }
        finally
        {
            IsBusy = false;
            PreviewLeftoversCommand.NotifyCanExecuteChanged();
            LaunchUninstallerCommand.NotifyCanExecuteChanged();
        }
    }

    [RelayCommand]
    public void Sort(string key)
    {
        if (string.IsNullOrWhiteSpace(key))
        {
            return;
        }

        if (string.Equals(SortKey, key, StringComparison.OrdinalIgnoreCase))
        {
            SortDescending = !SortDescending;
        }
        else
        {
            SortKey = key;
            SortDescending = !string.Equals(key, "name", StringComparison.OrdinalIgnoreCase);
        }

        ApplyFilter();
        OnPropertyChanged(nameof(SortSummary));
    }

    [RelayCommand]
    public void SelectAppsTab(string tab)
    {
        if (string.IsNullOrWhiteSpace(tab))
        {
            return;
        }

        var normalized = tab.Trim().ToLowerInvariant();
        if (normalized is not (AppsTabUninstall or AppsTabUpdates or AppsTabStartup))
        {
            return;
        }

        AppsTab = normalized;
    }

    [RelayCommand]
    public void SelectAllLeftovers()
    {
        foreach (var leftover in Leftovers)
        {
            leftover.IsSelected = true;
        }

        NotifyLeftoverSelectionState();
    }

    [RelayCommand(CanExecute = nameof(CanPreviewLeftovers))]
    public async Task PreviewLeftoversAsync()
    {
        if (SelectedApplication is null)
        {
            return;
        }

        IsBusy = true;
        Leftovers.Clear();
        NotifyLeftoverSelectionState();
        BeginOperation();
        IsProgressIndeterminate = true;
        CurrentTarget = Loc.F("Apps_ScanningLeftovers", SelectedApplication.Name);

        try
        {
            var leftovers = await _installedApplicationService.PreviewLeftoversAsync(
                SelectedApplication,
                _operationCancellation!.Token);
            RunOnUiThread(() =>
            {
                foreach (var leftover in leftovers)
                {
                    Leftovers.Add(leftover);
                    TrackLeftover(leftover);
                }

                var totalBytes = leftovers.Sum(leftover => leftover.SizeBytes);
                LeftoverSummary = leftovers.Count == 0
                    ? Loc.T("Apps_NoLeftoverCandidates")
                    : Loc.F("Apps_LeftoverCandidates", leftovers.Count, SystemTelemetryFormatter.Bytes(totalBytes));
                NotifyLeftoverSelectionState();
            });
        }
        catch (OperationCanceledException)
        {
            LeftoverSummary = Loc.T("Apps_LeftoverCancelled");
        }
        finally
        {
            IsBusy = false;
            IsProgressIndeterminate = false;
            CurrentTarget = Loc.T("Apps_CurrentTargetNone");
            EndOperation();
            PreviewLeftoversCommand.NotifyCanExecuteChanged();
            LaunchUninstallerCommand.NotifyCanExecuteChanged();
        }
    }

    [RelayCommand(CanExecute = nameof(CanLaunchUninstaller))]
    public async Task LaunchUninstallerAsync()
    {
        if (SelectedApplication is null)
        {
            return;
        }

        IsBusy = true;
        OutputLines.Clear();
        OnPropertyChanged(nameof(OutputText));

        try
        {
            var result = await _installedApplicationService.LaunchUninstallerAsync(SelectedApplication);
            AppendOutput(result.Succeeded ? result.StandardOutput : result.StandardError);
            Summary = result.Succeeded
                ? Loc.F("Apps_StartedUninstaller", SelectedApplication.Name)
                : Loc.F("Apps_UninstallerFailed", SelectedApplication.Name);
        }
        finally
        {
            IsBusy = false;
            LaunchUninstallerCommand.NotifyCanExecuteChanged();
        }
    }

    public ConfirmedDeletionAuthorization ConfirmSelectedLeftoverRemoval()
    {
        return _installedApplicationService.ConfirmLeftoverRemoval(
            Leftovers.Where(leftover => leftover.IsSelected).ToArray());
    }

    public async Task RemoveSelectedLeftoversAsync(ConfirmedDeletionAuthorization authorization)
    {
        if (IsBusy)
        {
            return;
        }

        var selected = Leftovers.Where(leftover => leftover.IsSelected).ToArray();
        if (selected.Length == 0)
        {
            return;
        }

        IsBusy = true;
        OutputLines.Clear();
        OnPropertyChanged(nameof(OutputText));
        BeginOperation();
        IsProgressIndeterminate = false;
        ProgressMaximum = 100;
        ProgressValue = 0;
        CurrentTarget = Loc.T("Apps_WaitingFirstLeftover");

        try
        {
            var progress = new Progress<DeletionProgress>(ApplyProgress);
            var batch = await _installedApplicationService.RemoveLeftoversAsync(
                selected,
                authorization,
                progress,
                _operationCancellation!.Token);
            RunOnUiThread(() =>
            {
                foreach (var result in batch.ItemResults)
                {
                    OutputLines.Add($"{LocLabels.StatusLabel(result.Status)} {result.Path} - {result.Message}");
                }

                foreach (var removed in batch.ItemResults
                    .Where(result => result.Status is SafeDeletionStatus.Recycled or SafeDeletionStatus.AlreadyAbsent)
                    .Select(result => result.Path)
                    .ToHashSet(StringComparer.OrdinalIgnoreCase))
                {
                    var item = Leftovers.FirstOrDefault(leftover => string.Equals(leftover.Path, removed, StringComparison.OrdinalIgnoreCase));
                    if (item is not null)
                    {
                        Leftovers.Remove(item);
                    }
                }

                LeftoverSummary = Loc.F(
                    "Apps_OutcomeSummary",
                    LocLabels.OutcomeLabel(batch.Outcome),
                    batch.RecycledCount,
                    batch.TotalSelectedItems,
                    batch.AlreadyAbsentCount,
                    batch.RejectedCount,
                    batch.FailedCount,
                    SystemTelemetryFormatter.Bytes(batch.RecycledBytes),
                    batch.OperationId);
                OnPropertyChanged(nameof(OutputText));
                NotifyLeftoverSelectionState();
            });
        }
        finally
        {
            IsBusy = false;
            IsProgressIndeterminate = false;
            CurrentTarget = Loc.T("Apps_CurrentTargetNone");
            EndOperation();
        }
    }

    [RelayCommand]
    public void Cancel()
    {
        _operationCancellation?.Cancel();
        Summary = Loc.T("Common_Cancelling");
    }

    [RelayCommand]
    public async Task CheckMoleAsync()
    {
        IsBusy = true;
        OutputLines.Clear();
        OnPropertyChanged(nameof(OutputText));

        try
        {
            var result = await _moleEngineService.ExecuteCommandAsync("--version", AppendOutput);
            Summary = result.Succeeded
                ? Loc.T("Apps_EnginePresent")
                : Loc.F("Apps_EngineCheckFailed", result.ExitCode);
        }
        finally
        {
            IsBusy = false;
        }
    }

    partial void OnSearchQueryChanged(string value)
    {
        ApplyFilter();
    }

    partial void OnSortKeyChanged(string value)
    {
        OnPropertyChanged(nameof(SortSummary));
    }

    partial void OnSortDescendingChanged(bool value)
    {
        OnPropertyChanged(nameof(SortSummary));
    }

    partial void OnSelectedApplicationChanged(InstalledApplication? value)
    {
        Leftovers.Clear();
        LeftoverSummary = value is null ? Loc.T("Apps_NoAppSelected") : Loc.F("Apps_Selected", value.Name);
        SyncExpandedRows();
        NotifySelectedApplicationState();
        NotifyLeftoverSelectionState();
    }

    partial void OnSelectedApplicationRowChanged(ApplicationRowViewModel? value)
    {
        SelectedApplication = value?.Application;
    }

    partial void OnAppsTabChanged(string value)
    {
        OnPropertyChanged(nameof(IsUninstallTab));
        OnPropertyChanged(nameof(IsUpdatesTab));
        OnPropertyChanged(nameof(IsStartupTab));
    }

    private void NotifySelectedApplicationState()
    {
        OnPropertyChanged(nameof(HasSelectedApplication));
        OnPropertyChanged(nameof(CanPreviewLeftovers));
        OnPropertyChanged(nameof(CanLaunchUninstaller));
        OnPropertyChanged(nameof(CanRemoveSelectedLeftovers));
        PreviewLeftoversCommand.NotifyCanExecuteChanged();
        LaunchUninstallerCommand.NotifyCanExecuteChanged();
    }

    partial void OnIsBusyChanged(bool value)
    {
        NotifySelectedApplicationState();
        NotifyLeftoverSelectionState();
        PreviewLeftoversCommand.NotifyCanExecuteChanged();
        LaunchUninstallerCommand.NotifyCanExecuteChanged();
        OnPropertyChanged(nameof(CanCancel));
        CancelCommand.NotifyCanExecuteChanged();
    }

    private void ApplyFilter()
    {
        var query = SearchQuery.Trim();
        IEnumerable<InstalledApplication> filtered = string.IsNullOrWhiteSpace(query)
            ? _allApplications
            : _allApplications
                .Where(app =>
                    app.Name.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                    app.Publisher.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                    app.Source.Contains(query, StringComparison.OrdinalIgnoreCase));

        filtered = SortApplications(filtered);

        var selectedId = SelectedApplication?.Id;
        ApplicationRowViewModel? selectedRow = null;

        Applications.Clear();
        foreach (var app in filtered.Take(500))
        {
            var row = new ApplicationRowViewModel(app)
            {
                IsExpanded = !string.IsNullOrWhiteSpace(selectedId) && string.Equals(app.Id, selectedId, StringComparison.OrdinalIgnoreCase)
            };
            Applications.Add(row);
            if (row.IsExpanded)
            {
                selectedRow = row;
            }
        }

        SelectedApplicationRow = selectedRow;
        OnPropertyChanged(nameof(AppsCountText));
        OnPropertyChanged(nameof(LoadedCountText));
    }

    private IEnumerable<InstalledApplication> SortApplications(IEnumerable<InstalledApplication> apps)
    {
        return SortKey.ToLowerInvariant() switch
        {
            "name" => SortDescending
                ? apps.OrderByDescending(app => app.Name, StringComparer.OrdinalIgnoreCase)
                : apps.OrderBy(app => app.Name, StringComparer.OrdinalIgnoreCase),
            "source" => SortDescending
                ? apps.OrderByDescending(app => app.Source, StringComparer.OrdinalIgnoreCase).ThenBy(app => app.Name, StringComparer.OrdinalIgnoreCase)
                : apps.OrderBy(app => app.Source, StringComparer.OrdinalIgnoreCase).ThenBy(app => app.Name, StringComparer.OrdinalIgnoreCase),
            _ => SortDescending
                ? apps.OrderByDescending(app => app.SizeBytes).ThenBy(app => app.Name, StringComparer.OrdinalIgnoreCase)
                : apps.OrderBy(app => app.SizeBytes).ThenBy(app => app.Name, StringComparer.OrdinalIgnoreCase)
        };
    }

    private void AppendOutput(string line)
    {
        RunOnUiThread(() =>
        {
            OutputLines.Add(line);
            OnPropertyChanged(nameof(OutputText));
        });
    }

    private void ApplyProgress(DeletionProgress progress)
    {
        RunOnUiThread(() =>
        {
            ProgressMaximum = 100;
            ProgressValue = Math.Clamp(progress.CompletionPercent, 0, 100);
            CurrentTarget = progress.CurrentPath ?? Loc.T("Apps_WaitingNextTarget");
        });
    }

    private void BeginOperation()
    {
        _operationCancellation?.Dispose();
        _operationCancellation = new CancellationTokenSource();
        OnPropertyChanged(nameof(CanCancel));
        CancelCommand.NotifyCanExecuteChanged();
    }

    private void EndOperation()
    {
        _operationCancellation?.Dispose();
        _operationCancellation = null;
        OnPropertyChanged(nameof(CanCancel));
        CancelCommand.NotifyCanExecuteChanged();
    }

    private void TrackLeftover(LeftoverCandidate leftover)
    {
        leftover.PropertyChanged += (_, e) =>
        {
            if (e.PropertyName == nameof(LeftoverCandidate.IsSelected))
            {
                NotifyLeftoverSelectionState();
            }
        };
    }

    private void SyncExpandedRows()
    {
        foreach (var row in Applications)
        {
            row.IsExpanded = SelectedApplication is not null &&
                string.Equals(row.Application.Id, SelectedApplication.Id, StringComparison.OrdinalIgnoreCase);
        }
    }

    private void NotifyLeftoverSelectionState()
    {
        OnPropertyChanged(nameof(HasLeftovers));
        OnPropertyChanged(nameof(LeftoverSelectionText));
        OnPropertyChanged(nameof(CanRemoveSelectedLeftovers));
    }
}
