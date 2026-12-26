using System.Runtime.InteropServices;

namespace BurrowWin.Ui;

/// <summary>
/// Normalizes the app's logical UI size to physical pixels: the XAML was authored at
/// 100% scaling, so on displays with a system scale factor (e.g. 125%) every control and
/// glyph would otherwise grow by that factor and look oversized. Rendering at 96 / dpi
/// keeps the on-screen size equal to the authored design regardless of display scaling.
/// </summary>
internal static class UiScale
{
    private const double DesignDpi = 96.0;

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr hwnd);

    public static double ForWindow(Microsoft.UI.Xaml.Window window)
    {
        try
        {
            var hwnd = WinRT.Interop.WindowNative.GetWindowHandle(window);
            var dpi = GetDpiForWindow(hwnd);
            if (dpi >= 48)
            {
                var scale = DesignDpi / dpi;
                return Math.Clamp(scale, 0.5, 1.0);
            }
        }
        catch
        {
            // Fall back to the authored size if the DPI cannot be queried.
        }

        return 1.0;
    }
}
