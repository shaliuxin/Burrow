using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.Foundation;

namespace BurrowWin.Ui;

/// <summary>
/// Lays out its single child in the full available area divided by <see cref="ZoomFactor"/>,
/// then draws the child scaled down by <see cref="ZoomFactor"/> anchored at the top-left.
/// This gives WinUI (which has no layout transform) a uniform UI zoom that also
/// transforms pointer hit-testing and scrolling.
/// </summary>
public sealed class ScaledContentHost : Panel
{
    private readonly ScaleTransform _transform = new();

    public ScaledContentHost(UIElement child, double scale)
    {
        ZoomFactor = scale > 0 ? scale : 1.0;
        Children.Add(child);
    }

    public double ZoomFactor { get; }

    protected override Size MeasureOverride(Size availableSize)
    {
        var width = double.IsInfinity(availableSize.Width) ? 0 : availableSize.Width / ZoomFactor;
        var height = double.IsInfinity(availableSize.Height) ? 0 : availableSize.Height / ZoomFactor;
        var inner = new Size(width, height);

        foreach (var child in Children)
        {
            child.Measure(inner);
        }

        return availableSize;
    }

    protected override Size ArrangeOverride(Size finalSize)
    {
        var rect = new Rect(0, 0, finalSize.Width / ZoomFactor, finalSize.Height / ZoomFactor);
        _transform.ScaleX = ZoomFactor;
        _transform.ScaleY = ZoomFactor;

        foreach (var child in Children)
        {
            child.RenderTransformOrigin = new Point(0, 0);
            child.RenderTransform = _transform;
            child.Arrange(rect);
        }

        return finalSize;
    }
}
