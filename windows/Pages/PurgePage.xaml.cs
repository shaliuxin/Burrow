using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using BurrowWin.ViewModels;
using BurrowWin.Localization;

namespace BurrowWin.Pages;

public sealed partial class PurgePage : Page
{
    public PurgePage()
    {
        InitializeComponent();
        ViewModel = App.GetService<PurgeViewModel>();
        DataContext = ViewModel;
    }

    public PurgeViewModel ViewModel { get; }

    private async void RemoveButton_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new ContentDialog
        {
            Title = Loc.T("Dlg_RemoveArtifacts_Title"),
            Content = Loc.T("Dlg_RemoveArtifacts_Content"),
            PrimaryButtonText = Loc.T("Common_Remove"),
            CloseButtonText = Loc.T("Common_Cancel"),
            XamlRoot = XamlRoot
        };

        if (await dialog.ShowAsync() == ContentDialogResult.Primary)
        {
            var authorization = ViewModel.ConfirmSelectedRemoval();
            await ViewModel.RemoveAsync(authorization);
        }
    }
}
