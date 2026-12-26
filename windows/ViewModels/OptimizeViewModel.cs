using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using BurrowWin.Localization;
using BurrowWin.Services;

namespace BurrowWin.ViewModels;

public partial class OptimizeViewModel : ViewModelBase
{
    private const int MaxOutputLines = 2_000;

    private readonly IMoleEngineService _moleEngine;
    private CancellationTokenSource? _operationCancellation;

    public OptimizeViewModel(IMoleEngineService moleEngine)
    {
        _moleEngine = moleEngine;
        Summary = Loc.T("Optimize_ReadySummary");
    }

    public ObservableCollection<string> OutputLines { get; } = new();

    [ObservableProperty]
    private string summary = string.Empty;

    [ObservableProperty]
    private bool isBusy;

    [ObservableProperty]
    private bool canOptimize = true;

    [ObservableProperty]
    private bool canPreview = true;

    [ObservableProperty]
    private string statusMessage = string.Empty;

    public string OutputText => string.Join(Environment.NewLine, OutputLines);

    public bool CanCancel => IsBusy && _operationCancellation is not null;

    [RelayCommand]
    public async Task PreviewAsync()
    {
        await RunAsync(dryRun: true);
    }

    [RelayCommand]
    public async Task OptimizeAsync()
    {
        await RunAsync(dryRun: false);
    }

    public void Cancel()
    {
        if (!IsBusy)
        {
            return;
        }

        StatusMessage = Loc.T("Common_Cancelling");
        _operationCancellation?.Cancel();
    }

    private async Task RunAsync(bool dryRun)
    {
        if (IsBusy)
        {
            return;
        }

        _operationCancellation?.Dispose();
        _operationCancellation = new CancellationTokenSource();
        var cancellationToken = _operationCancellation.Token;

        IsBusy = true;
        CanPreview = false;
        CanOptimize = false;
        RunOnUiThread(() =>
        {
            OutputLines.Clear();
            OnPropertyChanged(nameof(OutputText));
            StatusMessage = dryRun ? Loc.T("Optimize_Previewing") : Loc.T("Optimize_Running");
            Summary = StatusMessage;
        });

        var arguments = dryRun ? new[] { "optimize", "--dry-run" } : new[] { "optimize" };
        try
        {
            var result = await _moleEngine
                .ExecuteAsync(arguments, AppendOutput, cancellationToken)
                .ConfigureAwait(false);

            RunOnUiThread(() =>
            {
                if (dryRun)
                {
                    Summary = result.Succeeded ? Loc.T("Optimize_PreviewReadySummary") : Loc.T("Optimize_PreviewFailedSummary");
                    StatusMessage = result.WasCancelled
                        ? Loc.T("Common_Cancelling")
                        : result.Succeeded
                            ? Loc.T("Optimize_PreviewReadyStatus")
                            : Loc.T("Optimize_PreviewFailedStatus");
                }
                else
                {
                    Summary = result.Succeeded ? Loc.T("Optimize_CompletedSummary") : Loc.T("Optimize_FailedSummary");
                    StatusMessage = result.Succeeded
                        ? Loc.T("Optimize_CompletedStatus")
                        : result.WasCancelled
                            ? Loc.T("Common_Cancelling")
                            : Loc.T("Optimize_FailedStatus");
                }
            });
        }
        catch (Exception ex)
        {
            AppendOutput(ex.Message);
            RunOnUiThread(() =>
            {
                Summary = dryRun ? Loc.T("Optimize_PreviewFailedSummary") : Loc.T("Optimize_FailedSummary");
                StatusMessage = dryRun ? Loc.T("Optimize_PreviewFailedStatus") : Loc.T("Optimize_FailedStatus");
            });
        }
        finally
        {
            RunOnUiThread(() =>
            {
                IsBusy = false;
                CanPreview = true;
                CanOptimize = true;
                OnPropertyChanged(nameof(CanCancel));
            });
        }
    }

    private void AppendOutput(string line)
    {
        var cleaned = CleanPreviewParser.StripAnsi(line).TrimEnd('\r');
        if (string.IsNullOrWhiteSpace(cleaned))
        {
            return;
        }

        RunOnUiThread(() =>
        {
            if (OutputLines.Count >= MaxOutputLines)
            {
                OutputLines.RemoveAt(0);
            }

            OutputLines.Add(cleaned);
            OnPropertyChanged(nameof(OutputText));
        });
    }
}
