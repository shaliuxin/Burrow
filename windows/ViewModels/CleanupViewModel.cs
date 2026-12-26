using System.Collections.ObjectModel;
using System.Globalization;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using BurrowWin.Localization;
using BurrowWin.Models;
using BurrowWin.Services;

namespace BurrowWin.ViewModels;

public partial class CleanupViewModel : ViewModelBase
{
    private const int MaxOutputLines = 2_000;

    private readonly IMoleEngineService _moleEngine;
    private CancellationTokenSource? _operationCancellation;

    public CleanupViewModel(IMoleEngineService moleEngine)
    {
        _moleEngine = moleEngine;
        Summary = Loc.T("Cleanup_ReadySummary");
    }

    public ObservableCollection<CleanupPreviewItem> PreviewItems { get; } = new();

    public ObservableCollection<string> OutputLines { get; } = new();

    [ObservableProperty]
    private string summary = string.Empty;

    [ObservableProperty]
    private bool isBusy;

    [ObservableProperty]
    private bool canClean;

    [ObservableProperty]
    private bool canPreview = true;

    [ObservableProperty]
    private string statusMessage = string.Empty;

    public string OutputText => string.Join(Environment.NewLine, OutputLines);

    public bool CanCancel => IsBusy && _operationCancellation is not null;

    [RelayCommand]
    public async Task ScanAsync()
    {
        await RunAsync(dryRun: true);
    }

    [RelayCommand]
    public async Task CleanAsync()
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
        CanClean = false;
        RunOnUiThread(() =>
        {
            PreviewItems.Clear();
            OutputLines.Clear();
            OnPropertyChanged(nameof(OutputText));
            StatusMessage = dryRun ? Loc.T("Cleanup_Scanning") : Loc.T("Cleanup_Cleaning");
            Summary = StatusMessage;
        });

        var arguments = dryRun ? new[] { "clean", "--dry-run" } : new[] { "clean" };
        try
        {
            var result = await _moleEngine
                .ExecuteAsync(arguments, AppendOutput, cancellationToken)
                .ConfigureAwait(false);

            if (dryRun)
            {
                var items = CleanPreviewParser.Parse(result.CombinedOutput);
                var totalBytes = items.Sum(item => item.SizeBytes);
                var summary = items.Count == 0
                    ? Loc.T("Cleanup_NothingFound")
                    : Loc.F("Cleanup_PreviewSummary", items.Count, FormatBytes(totalBytes));

                RunOnUiThread(() =>
                {
                    PreviewItems.Clear();
                    foreach (var item in items)
                    {
                        PreviewItems.Add(item);
                    }

                    Summary = summary;
                    CanClean = result.Succeeded && items.Count > 0;
                    StatusMessage = result.WasCancelled
                        ? Loc.T("Common_Cancelling")
                        : result.Succeeded
                            ? Loc.T("Cleanup_PreviewReady")
                            : Loc.T("Cleanup_PreviewFailed");
                });
            }
            else
            {
                RunOnUiThread(() =>
                {
                    Summary = result.Succeeded
                        ? Loc.T("Cleanup_CompletedSummary")
                        : result.WasCancelled
                            ? Loc.T("Common_Cancelling")
                            : Loc.T("Cleanup_FailedSummary");
                    StatusMessage = result.Succeeded
                        ? Loc.T("Cleanup_CompletedStatus")
                        : result.WasCancelled
                            ? Loc.T("Common_Cancelling")
                            : Loc.T("Cleanup_FailedStatus");
                });
            }
        }
        catch (Exception ex)
        {
            AppendOutput(ex.Message);
            RunOnUiThread(() =>
            {
                Summary = Loc.T("Cleanup_FailedSummary");
                StatusMessage = Loc.T("Cleanup_FailedStatus");
            });
        }
        finally
        {
            RunOnUiThread(() =>
            {
                IsBusy = false;
                CanPreview = true;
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

    private static string FormatBytes(long bytes)
    {
        string[] units = { "B", "KB", "MB", "GB", "TB" };
        double value = Math.Max(0, bytes);
        var unit = 0;
        while (value >= 1024 && unit < units.Length - 1)
        {
            value /= 1024;
            unit++;
        }

        return string.Create(CultureInfo.InvariantCulture, $"{value:0.#} {units[unit]}");
    }
}
