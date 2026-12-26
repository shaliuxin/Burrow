using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;

namespace BurrowWin.Localization;

/// <summary>
/// Attached properties that localize XAML literals without a code-behind line
/// per element: <c>loc:LocalizedText.Key="Settings_Title"</c>. WinUI 3 does
/// not allow custom markup extensions, so the value is pushed from here.
/// </summary>
public static class LocalizedText
{
    public static readonly DependencyProperty KeyProperty = DependencyProperty.RegisterAttached(
        "Key",
        typeof(string),
        typeof(LocalizedText),
        new PropertyMetadata(null, OnKeyChanged));

    public static readonly DependencyProperty OnKeyProperty = DependencyProperty.RegisterAttached(
        "OnKey",
        typeof(string),
        typeof(LocalizedText),
        new PropertyMetadata(null, OnToggleKeyChanged));

    public static readonly DependencyProperty OffKeyProperty = DependencyProperty.RegisterAttached(
        "OffKey",
        typeof(string),
        typeof(LocalizedText),
        new PropertyMetadata(null, OnToggleKeyChanged));

    public static void SetKey(DependencyObject element, string value) => element.SetValue(KeyProperty, value);

    public static string? GetKey(DependencyObject element) => (string?)element.GetValue(KeyProperty);

    public static void SetOnKey(DependencyObject element, string value) => element.SetValue(OnKeyProperty, value);

    public static string? GetOnKey(DependencyObject element) => (string?)element.GetValue(OnKeyProperty);

    public static void SetOffKey(DependencyObject element, string value) => element.SetValue(OffKeyProperty, value);

    public static string? GetOffKey(DependencyObject element) => (string?)element.GetValue(OffKeyProperty);

    private static void OnKeyChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
    {
        if (e.NewValue is not string key || string.IsNullOrEmpty(key))
        {
            return;
        }

        var text = Loc.T(key);
        switch (d)
        {
            case TextBlock textBlock:
                textBlock.Text = text;
                break;
            case TextBox textBox:
                textBox.PlaceholderText = text;
                break;
            case ContentControl contentControl:
                contentControl.Content = text;
                break;
        }
    }

    private static void OnToggleKeyChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
    {
        if (d is not ToggleSwitch toggle)
        {
            return;
        }

        var onKey = GetOnKey(toggle);
        if (!string.IsNullOrEmpty(onKey))
        {
            toggle.OnContent = Loc.T(onKey);
        }

        var offKey = GetOffKey(toggle);
        if (!string.IsNullOrEmpty(offKey))
        {
            toggle.OffContent = Loc.T(offKey);
        }
    }
}
