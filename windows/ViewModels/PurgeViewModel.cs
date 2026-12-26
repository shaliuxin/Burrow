using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Diagnostics;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using BurrowWin.Models;
using BurrowWin.Services;
using BurrowWin.Localization;

namespace BurrowWin.ViewModels;

public partial class PurgeViewModel : ViewModelBase
{
    private readonly IMoleEngineService _moleEngineService;
    private readonly IPurgeArtifactService _purgeArtifactService;
    private readonly IOperationHistoryService _operationHistoryService;
    private CancellationTokenSource? _operationCancellation;

    public PurgeViewModel(
        IMoleEngineService moleEngineService,
        IPurgeArtifactService purgeArtifactService,
        IOperationHistoryService operationHistoryService)
    {
        _moleEngineService = moleEngineService;
        _purgeArtifactService = purgeArtifactService;
        _operationHistoryService = operationHistoryService;
    }

    public ObservableCollection<PurgeProjectCandidate> Projects { get; } = new();

    public ObservableCollection<string> OutputLines { get; } = new();

    [ObservableProperty]
    private bool isBusy;

    [ObservableProperty]
    private bool canRemove;

    [ObservableProperty]
    private string summary = Loc.T("Purge_Ready");

    [ObservableProperty]
    private string selectedSummary = Loc.T("Purge_ZeroProjects");

    [ObservableProperty]
    private string engineSummary = Loc.T("Purge_EngineSummary");

    [ObservableProperty]
    private string currentTarget = Loc.T("Purge_CurrentTargetNone");

    [ObservableProperty]
    private int progressValue;

    [ObservableProperty]
    private int progressMaximum = 100;

    [ObservableProperty]
    private bool isProgressIndeterminate;

    public string OutputText => string.Join(Environment.NewLine, OutputLines);

    public bool CanStartOperation => !IsBusy;

    public bool CanCancel => IsBusy && _operationCancellation is not null;

    [RelayCommand]
    public async Task PreviewAsync()
    {
        if (IsBusy)
        {
            return;
        }

        var startedAt = Stopwatch.GetTimestamp();
        var succeeded = false;
        var historySummary = Loc.T("Purge_HistoryNotFinished");

        IsBusy = true;
        CanRemove = false;
        ClearProjects();
        OutputLines.Clear();
        OnPropertyChanged(nameof(OutputText));
        Summary = Loc.T("Purge_Scanning");
        CurrentTarget = Loc.T("Purge_ScanningRoots");
        IsProgressIndeterminate = true;
        BeginOperation();

        try
        {
            var availability = _moleEngineService.GetAvailability();
            EngineSummary = availability.IsAvailable
                ? Loc.F("Purge_EngineAvailable", availability.Path)
                : Loc.F("Purge_EngineFallback", availability.Message);

            var projects = await _purgeArtifactService.PreviewAsync(
                cancellationToken: _operationCancellation!.Token).ConfigureAwait(false);
            succeeded = true;
            historySummary = BuildPreviewSummary(projects);

            RunOnUiThread(() =>
            {
                ClearProjects();
                foreach (var project in projects)
                {
                    project.PropertyChanged += Project_PropertyChanged;
                    Projects.Add(project);
                }

                Summary = historySummary;
                UpdateSelectionState();
            });
        }
        catch (OperationCanceledException)
        {
            historySummary = Loc.T("Purge_HistoryCancelled");
            RunOnUiThread(() => Summary = historySummary);
        }
        finally
        {
            await RecordHistoryAsync(
                "purge-preview",
                "project artifacts",
                succeeded,
                Stopwatch.GetElapsedTime(startedAt),
                historySummary).ConfigureAwait(false);

            RunOnUiThread(() =>
            {
                IsBusy = false;
                IsProgressIndeterminate = false;
                CurrentTarget = Loc.T("Purge_CurrentTargetNone");
                UpdateSelectionState();
                EndOperation();
            });
        }
    }

    public ConfirmedDeletionAuthorization ConfirmSelectedRemoval()
    {
        return _purgeArtifactService.ConfirmRemoval(
            Projects.Where(project => project.IsSelected).ToList());
    }

    public async Task RemoveAsync(ConfirmedDeletionAuthorization authorization)
    {
        if (IsBusy)
        {
            return;
        }

        var selectedProjects = Projects.Where(project => project.IsSelected).ToList();
        if (selectedProjects.Count == 0)
        {
            return;
        }

        var startedAt = Stopwatch.GetTimestamp();
        var historySummary = Loc.T("Purge_RemovalNotFinished");

        IsBusy = true;
        CanRemove = false;
        OutputLines.Clear();
        OnPropertyChanged(nameof(OutputText));
        Summary = Loc.T("Purge_Removing");
        BeginOperation();
        IsProgressIndeterminate = false;
        ProgressMaximum = 100;
        ProgressValue = 0;
        CurrentTarget = Loc.T("Purge_WaitingFirstArtifact");

        try
        {
            var progress = new Progress<DeletionProgress>(ApplyProgress);
            var batch = await _purgeArtifactService.RemoveAsync(
                selectedProjects,
                authorization,
                progress,
                _operationCancellation!.Token).ConfigureAwait(false);
            historySummary = BuildRemovalSummary(batch, Loc.T("Purge_NounArtifacts"));

            RunOnUiThread(() =>
            {
                foreach (var result in batch.ItemResults)
                {
                    OutputLines.Add($"{LocLabels.StatusLabel(result.Status)}: {result.Path} {result.Message}");
                }

                Summary = historySummary;
                OnPropertyChanged(nameof(OutputText));
            });

            await RecordBatchHistoryAsync(
                "purge-remove",
                $"{selectedProjects.Count} selected projects",
                batch,
                Stopwatch.GetElapsedTime(startedAt),
                historySummary).ConfigureAwait(false);
        }
        finally
        {
            RunOnUiThread(() =>
            {
                IsBusy = false;
                IsProgressIndeterminate = false;
                CurrentTarget = Loc.T("Purge_CurrentTargetNone");
                UpdateSelectionState();
                EndOperation();
            });
        }
    }

    [RelayCommand]
    public void Cancel()
    {
        _operationCancellation?.Cancel();
        Summary = Loc.T("Common_Cancelling");
    }

    [RelayCommand]
    public void SelectAll()
    {
        foreach (var project in Projects)
        {
            project.IsSelected = true;
        }

        UpdateSelectionState();
    }

    [RelayCommand]
    public void ClearSelection()
    {
        foreach (var project in Projects)
        {
            project.IsSelected = false;
        }

        UpdateSelectionState();
    }

    [RelayCommand]
    public async Task CheckMoleAsync()
    {
        IsBusy = true;
        try
        {
            var result = await _moleEngineService.ExecuteCommandAsync("purge --help", AppendOutput).ConfigureAwait(false);
            RunOnUiThread(() =>
            {
                EngineSummary = result.Succeeded
                    ? Loc.T("Purge_EnginePresent")
                    : Loc.F("Purge_EnginePresentFailed", result.ExitCode);
            });
        }
        finally
        {
            RunOnUiThread(() => IsBusy = false);
        }
    }

    private void Project_PropertyChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(PurgeProjectCandidate.IsSelected))
        {
            UpdateSelectionState();
        }
    }

    private void UpdateSelectionState()
    {
        var selected = Projects.Where(project => project.IsSelected).ToList();
        var selectedBytes = selected.Sum(project => project.TotalSizeBytes);
        SelectedSummary = Loc.F("Purge_ProjectsSummary", selected.Count, SystemTelemetryFormatter.Bytes(selectedBytes));
        CanRemove = selected.Count > 0 && !IsBusy;
    }

    private void ClearProjects()
    {
        foreach (var project in Projects)
        {
            project.PropertyChanged -= Project_PropertyChanged;
        }

        Projects.Clear();
        UpdateSelectionState();
    }

    private static string BuildPreviewSummary(IReadOnlyList<PurgeProjectCandidate> projects)
    {
        if (projects.Count == 0)
        {
            return Loc.T("Purge_NoneFound");
        }

        var totalBytes = projects.Sum(project => project.TotalSizeBytes);
        var totalArtifacts = projects.Sum(project => project.ArtifactCount);
        return Loc.F("Purge_PreviewSummary", projects.Count, totalArtifacts, SystemTelemetryFormatter.Bytes(totalBytes));
    }

    private static string BuildRemovalSummary(DeletionBatchResult batch, string noun)
    {
        return Loc.F(
            "Purge_RemovalSummary",
            LocLabels.OutcomeLabel(batch.Outcome),
            batch.RecycledCount,
            batch.TotalSelectedItems,
            noun,
            batch.AlreadyAbsentCount,
            batch.RejectedCount,
            batch.FailedCount,
            SystemTelemetryFormatter.Bytes(batch.RecycledBytes),
            batch.OperationId);
    }

    private void ApplyProgress(DeletionProgress progress)
    {
        RunOnUiThread(() =>
        {
            ProgressMaximum = 100;
            ProgressValue = Math.Clamp(progress.CompletionPercent, 0, 100);
            CurrentTarget = progress.CurrentPath ?? Loc.T("Purge_WaitingNextTarget");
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

    partial void OnIsBusyChanged(bool value)
    {
        OnPropertyChanged(nameof(CanStartOperation));
        OnPropertyChanged(nameof(CanCancel));
        CancelCommand.NotifyCanExecuteChanged();
    }

    private void AppendOutput(string line)
    {
        RunOnUiThread(() =>
        {
            OutputLines.Add(line);
            OnPropertyChanged(nameof(OutputText));
        });
    }

    private async Task RecordHistoryAsync(
        string operation,
        string arguments,
        bool succeeded,
        TimeSpan duration,
        string historySummary)
    {
        var entry = new OperationHistoryEntry(
            DateTimeOffset.UtcNow,
            "burrowwin",
            operation,
            arguments,
            succeeded ? 0 : 1,
            succeeded,
            (long)duration.TotalMilliseconds,
            historySummary);

        try
        {
            await _operationHistoryService.RecordAsync(entry).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
        }
    }

    private async Task RecordBatchHistoryAsync(
        string operation,
        string arguments,
        DeletionBatchResult batch,
        TimeSpan duration,
        string historySummary)
    {
        var entry = new OperationHistoryEntry(
            DateTimeOffset.UtcNow,
            "burrowwin",
            operation,
            arguments,
            batch.ExitCode,
            batch.Succeeded,
            (long)duration.TotalMilliseconds,
            historySummary,
            batch.Outcome,
            batch.OperationId,
            batch.RecycledCount,
            batch.AlreadyAbsentCount,
            batch.RejectedCount,
            batch.FailedCount,
            batch.ProcessedCount,
            batch.TotalSelectedItems,
            batch.RecycledBytes,
            batch.Cancelled);

        try
        {
            await _operationHistoryService.RecordAsync(entry).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
        }
    }
}
