using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using BurrowWin.Models;
using BurrowWin.Services;
using BurrowWin.Localization;

namespace BurrowWin.ViewModels;

public partial class ActivityViewModel : ViewModelBase
{
    private readonly IOperationHistoryService _operationHistoryService;

    public ActivityViewModel(IOperationHistoryService operationHistoryService)
    {
        _operationHistoryService = operationHistoryService;
        HistoryPath = _operationHistoryService.HistoryFilePath;
    }

    public ObservableCollection<OperationHistoryEntry> Entries { get; } = new();

    [ObservableProperty]
    private string summary = Loc.T("Activity_NoActivityLoaded");

    [ObservableProperty]
    private string historyPath = string.Empty;

    [RelayCommand]
    public async Task RefreshAsync()
    {
        var entries = await _operationHistoryService.ReadRecentAsync(50);
        RunOnUiThread(() =>
        {
            Entries.Clear();
            foreach (var entry in entries)
            {
                Entries.Add(entry);
            }

            Summary = entries.Count == 0 ? Loc.T("Activity_NoneYet") : Loc.F("Activity_CountFormat", entries.Count);
        });
    }
}
