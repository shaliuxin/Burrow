using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml;
using BurrowWin.Ui;
using BurrowWin.ViewModels;
using System.ComponentModel;
using BurrowWin.Localization;

namespace BurrowWin.Pages;

public sealed partial class UninstallPage : Page
{
    private bool _loadStarted;

    public UninstallPage()
    {
        InitializeComponent();
        ViewModel = App.GetService<UninstallViewModel>();
        DataContext = ViewModel;
        ViewModel.PropertyChanged += ViewModel_PropertyChanged;
    }

    public UninstallViewModel ViewModel { get; }

    private async void UninstallPage_Loaded(object sender, RoutedEventArgs e)
    {
        if (_loadStarted)
        {
            return;
        }

        _loadStarted = true;
        await ViewModel.LoadAsync();
        UpdateAppsSurface();
        BurrowButtonVisualState.FreezeTree(this);
    }

    private void ViewModel_PropertyChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName is nameof(UninstallViewModel.AppsTab))
        {
            UpdateAppsSurface();
        }

        if (e.PropertyName is nameof(UninstallViewModel.SortKey))
        {
            UpdateSortVisuals();
        }
    }

    private void AppsTabButton_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button button || button.Tag is not string tab)
        {
            return;
        }

        ViewModel.SelectAppsTabCommand.Execute(tab);
        UpdateAppsSurface();
    }

    private async void UninstallButton_Click(object sender, RoutedEventArgs e)
    {
        var appName = ViewModel.SelectedApplication?.Name ?? Loc.T("Apps_FallbackAppName");
        var dialog = new ContentDialog
        {
            XamlRoot = XamlRoot,
            Title = Loc.T("Apps_UninstallDialogTitle"),
            Content = Loc.F("Apps_UninstallDialogContent", appName),
            PrimaryButtonText = Loc.T("Apps_StartButton"),
            CloseButtonText = Loc.T("Common_Cancel"),
            DefaultButton = ContentDialogButton.Close
        };

        var result = await dialog.ShowAsync();
        if (result == ContentDialogResult.Primary)
        {
            await ViewModel.LaunchUninstallerAsync();
        }
    }

    private async void RemoveLeftoversButton_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new ContentDialog
        {
            XamlRoot = XamlRoot,
            Title = Loc.T("Apps_RemoveDialogTitle"),
            Content = Loc.T("Apps_RemoveDialogContent"),
            PrimaryButtonText = Loc.T("Common_Remove"),
            CloseButtonText = Loc.T("Common_Cancel"),
            DefaultButton = ContentDialogButton.Close
        };

        var result = await dialog.ShowAsync();
        if (result == ContentDialogResult.Primary)
        {
            var authorization = ViewModel.ConfirmSelectedLeftoverRemoval();
            await ViewModel.RemoveSelectedLeftoversAsync(authorization);
        }
    }

    private async void UnsupportedAppsFeatureButton_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new ContentDialog
        {
            XamlRoot = XamlRoot,
            Title = Loc.T("Apps_UpdatesDialogTitle"),
            Content = Loc.T("Apps_UpdatesDialogContent"),
            CloseButtonText = Loc.T("Common_Ok"),
            DefaultButton = ContentDialogButton.Close
        };

        await dialog.ShowAsync();
    }

    private void UpdateAppsSurface()
    {
        SetSegmentButton(UninstallTabButton, ViewModel.IsUninstallTab);
        SetSegmentButton(UpdatesTabButton, ViewModel.IsUpdatesTab);
        SetSegmentButton(StartupTabButton, ViewModel.IsStartupTab);

        UninstallContent.Visibility = ViewModel.IsUninstallTab ? Visibility.Visible : Visibility.Collapsed;
        UpdatesContent.Visibility = ViewModel.IsUpdatesTab ? Visibility.Visible : Visibility.Collapsed;
        StartupContent.Visibility = ViewModel.IsStartupTab ? Visibility.Visible : Visibility.Collapsed;

        UpdateSortVisuals();
    }

    private void UpdateSortVisuals()
    {
        SetSortButton(NameSortButton, "name");
        SetSortButton(SizeSortButton, "size");
        SetSortButton(SourceSortButton, "source");
    }

    private void SetSortButton(Button button, string key)
    {
        var isSelected = string.Equals(ViewModel.SortKey, key, StringComparison.OrdinalIgnoreCase);
        SetSegmentButton(button, isSelected);
    }

    private static void SetSegmentButton(Button button, bool isSelected)
    {
        button.Style = (Style)Application.Current.Resources[
            isSelected ? "BurrowTopNavButtonSelectedStyle" : "BurrowTopNavButtonStyle"];
        BurrowButtonVisualState.ApplyNavigationState(button, isSelected);
    }
}
