using CommunityToolkit.Mvvm.ComponentModel;
using Microsoft.UI.Xaml;
using BurrowWin.Models;
using BurrowWin.Localization;

namespace BurrowWin.ViewModels;

public partial class ApplicationRowViewModel : ObservableObject
{
    public ApplicationRowViewModel(InstalledApplication application)
    {
        Application = application;
    }

    public InstalledApplication Application { get; }

    public string Id => Application.Id;

    public string Name => Application.Name;

    public string VersionText => string.IsNullOrWhiteSpace(Application.Version) ? Loc.T("Apps_VersionUnknown") : $"v{Application.Version}";

    public string Source => Application.Source;

    public string InstallLocation => string.IsNullOrWhiteSpace(Application.InstallLocation)
        ? Loc.T("Apps_NoInstallPath")
        : Application.InstallLocation;

    public string Initials => Application.Initials;

    public string SizeText => Application.SizeText;

    public string DetailLine => $"{VersionText} - {LocLabels.SourceLabel(Source)} - {InstallLocation}";

    public string RightSummary => Application.SizeText;

    public string ChevronText => IsExpanded ? "v" : ">";

    public Visibility DetailVisibility => IsExpanded ? Visibility.Visible : Visibility.Collapsed;

    [ObservableProperty]
    private bool isExpanded;

    partial void OnIsExpandedChanged(bool value)
    {
        OnPropertyChanged(nameof(ChevronText));
        OnPropertyChanged(nameof(DetailVisibility));
    }
}
