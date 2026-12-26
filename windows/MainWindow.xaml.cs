using Microsoft.UI.Windowing;
using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media;
using BurrowWin.Views;

namespace BurrowWin;

public sealed partial class MainWindow : Window
{
    private static readonly Windows.UI.Color TitleBarColor = Windows.UI.Color.FromArgb(255, 13, 15, 15);

    public MainWindow()
    {
        InitializeComponent();

        ExtendsContentIntoTitleBar = true;
        SystemBackdrop = new MicaBackdrop();
        AppWindow.TitleBar.PreferredHeightOption = TitleBarHeightOption.Tall;
        AppWindow.TitleBar.BackgroundColor = TitleBarColor;
        AppWindow.TitleBar.InactiveBackgroundColor = TitleBarColor;
        AppWindow.TitleBar.ButtonBackgroundColor = TitleBarColor;
        AppWindow.TitleBar.ButtonInactiveBackgroundColor = TitleBarColor;
        AppWindow.TitleBar.ButtonHoverBackgroundColor = Windows.UI.Color.FromArgb(48, 255, 255, 255);
        AppWindow.TitleBar.ButtonPressedBackgroundColor = Windows.UI.Color.FromArgb(64, 255, 255, 255);
        AppWindow.TitleBar.ButtonForegroundColor = Colors.White;
        AppWindow.TitleBar.ButtonInactiveForegroundColor = Colors.Gray;
        AppWindow.SetIcon("Assets/AppIcon.ico");

        LoadShell(null);
    }

    /// <summary>The shell currently hosted in the window (replaced on language changes).</summary>
    public ShellPage? CurrentShell { get; private set; }

    /// <summary>
    /// Rebuilds the whole visual tree in the current UI language and optionally
    /// re-opens the given route.
    /// </summary>
    public void ReloadShell(string? route)
    {
        LoadShell(route);
    }

    private void LoadShell(string? route)
    {
        var shellPage = App.GetService<ShellPage>();
        shellPage.PendingRoute = route;
        CurrentShell = shellPage;
        // Compensate for the display scale factor so controls and text render at the
        // authored (100% DPI) size instead of appearing oversized on scaled displays.
        Content = new BurrowWin.Ui.ScaledContentHost(shellPage, BurrowWin.Ui.UiScale.ForWindow(this));
        shellPage.InitializeForWindow(this);
    }
}
