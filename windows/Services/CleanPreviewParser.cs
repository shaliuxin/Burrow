using BurrowWin.Models;
using System.Globalization;
using System.Text.RegularExpressions;

namespace BurrowWin.Services;

public static class CleanPreviewParser
{
    private static readonly Regex AnsiEscapePattern = new(@"\x1B\[[0-9;?]*[ -/]*[@-~]", RegexOptions.Compiled);

    // Current Mole Windows dry-run line: "  → User temp files (>7d old) (21 items, 3.3MB dry)"
    // The label itself may contain parentheses, so the size/count group is the trailing " (... dry)".
    private static readonly Regex MoleItemPattern = new(
        @"^\s*(?:→|->)\s+(?<label>.+?)(?:\s+\((?<summary>[^()]*?)\s+dry\))?\s*$",
        RegexOptions.Compiled);

    private static readonly Regex MoleCountPattern = new(@"(\d[\d,]*)\s+items?", RegexOptions.Compiled);
    private static readonly Regex MoleSizePattern = new(
        @"(\d+(?:[.,]\d+)?)\s*(TB|GB|MB|KB|B)\b",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex GameMediaCategory = new(@"^Game media \(.+\)$", RegexOptions.Compiled);

    // Section headings emitted by Mole's Start-Section calls. Only these lines start a category,
    // so miscellaneous engine output (stats tables, banners) is never mistaken for a category.
    private static readonly HashSet<string> KnownCategories = new(StringComparer.OrdinalIgnoreCase)
    {
        "User temp files",
        "User essentials",
        "Browser caches",
        "Application caches",
        "GPU shader caches",
        "System caches",
        "Developer tools",
        "Applications",
        "Orphaned app data",
        "System cleanup"
    };

    public const string UnknownSizeText = "—";

    public static string StripAnsi(string? text)
    {
        if (string.IsNullOrEmpty(text))
        {
            return string.Empty;
        }

        return AnsiEscapePattern.Replace(text, string.Empty);
    }

    public static IReadOnlyList<CleanupPreviewItem> Parse(string text)
    {
        var items = new List<CleanupPreviewItem>();
        if (string.IsNullOrEmpty(text))
        {
            return items;
        }

        string? category = null;

        foreach (var rawLine in StripAnsi(text).Split('\n'))
        {
            var line = rawLine.TrimEnd('\r');
            var trimmed = line.Trim();
            if (trimmed.Length == 0)
            {
                continue;
            }

            // Legacy export-list format: "=== Category ===" followed by "path  # size, count items".
            if (trimmed.StartsWith("===", StringComparison.Ordinal) && trimmed.EndsWith("===", StringComparison.Ordinal))
            {
                category = trimmed.Trim('=').Trim();
                continue;
            }

            if (trimmed.StartsWith('#'))
            {
                continue;
            }

            var heading = TryReadMoleCategory(trimmed);
            if (heading is not null)
            {
                category = heading;
                continue;
            }

            if (category is null)
            {
                continue;
            }

            var lineStart = line.TrimStart();
            if (lineStart.StartsWith('→') || lineStart.StartsWith("->", StringComparison.Ordinal))
            {
                var moleItem = TryParseMoleItem(category, line);
                if (moleItem is not null)
                {
                    items.Add(moleItem);
                }

                continue;
            }

            var markerIndex = trimmed.IndexOf(" #", StringComparison.Ordinal);
            if (markerIndex < 0)
            {
                continue;
            }

            var path = trimmed[..markerIndex].Trim();
            var metadata = trimmed[(markerIndex + 2)..].Trim();
            var parts = metadata.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
            if (path.Length == 0 || parts.Length == 0)
            {
                continue;
            }

            var sizeText = parts[0];
            var itemCount = TryParseItemCount(parts.Skip(1).FirstOrDefault());
            items.Add(new CleanupPreviewItem(category, path, sizeText, ParseSize(sizeText), itemCount));
        }

        return items;
    }

    private static string? TryReadMoleCategory(string trimmedLine)
    {
        // Headings are printed with a leading icon glyph that may arrive as '?', U+FFFD or another symbol.
        var index = 0;
        while (index < trimmedLine.Length && !char.IsLetterOrDigit(trimmedLine[index]) && trimmedLine[index] != '(')
        {
            index++;
        }

        var candidate = trimmedLine[index..].Trim();
        if (KnownCategories.Contains(candidate) || GameMediaCategory.IsMatch(candidate))
        {
            return candidate;
        }

        return null;
    }

    private static CleanupPreviewItem? TryParseMoleItem(string category, string line)
    {
        var match = MoleItemPattern.Match(line);
        if (!match.Success)
        {
            return null;
        }

        var label = match.Groups["label"].Value.Trim();
        if (label.Length == 0)
        {
            return null;
        }

        var summary = match.Groups["summary"].Success ? match.Groups["summary"].Value.Trim() : string.Empty;
        var count = TryParseMoleCount(summary);
        var sizeMatch = MoleSizePattern.Match(summary);
        var sizeText = sizeMatch.Success ? sizeMatch.Value : UnknownSizeText;
        var sizeBytes = sizeMatch.Success
            ? (long)(ParseNumber(sizeMatch.Groups[1].Value) * UnitMultiplier(sizeMatch.Groups[2].Value))
            : 0;
        return new CleanupPreviewItem(category, label, sizeText, sizeBytes, count);
    }

    private static int? TryParseMoleCount(string summary)
    {
        var match = MoleCountPattern.Match(summary);
        if (!match.Success)
        {
            return null;
        }

        var digits = match.Groups[1].Value.Replace(",", string.Empty, StringComparison.Ordinal);
        return int.TryParse(digits, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) ? value : null;
    }

    private static double ParseNumber(string value)
    {
        return double.TryParse(value.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed)
            ? parsed
            : 0;
    }

    private static double UnitMultiplier(string unit)
    {
        return unit.ToUpperInvariant() switch
        {
            "TB" => 1_099_511_627_776d,
            "GB" => 1_073_741_824d,
            "MB" => 1_048_576d,
            "KB" => 1024d,
            _ => 1d
        };
    }

    private static int? TryParseItemCount(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        var number = new string(text.TakeWhile(char.IsDigit).ToArray());
        return int.TryParse(number, out var value) ? value : null;
    }

    private static long ParseSize(string text)
    {
        var normalized = text.Trim().ToUpperInvariant();
        var units = new (string Suffix, double Multiplier)[]
        {
            ("TB", 1_099_511_627_776d),
            ("GB", 1_073_741_824d),
            ("MB", 1_048_576d),
            ("KB", 1024d),
            ("B", 1d)
        };

        foreach (var (suffix, multiplier) in units)
        {
            if (!normalized.EndsWith(suffix, StringComparison.Ordinal))
            {
                continue;
            }

            var number = normalized[..^suffix.Length].Trim();
            return double.TryParse(number, NumberStyles.Float, CultureInfo.InvariantCulture, out var value)
                ? (long)(value * multiplier)
                : 0;
        }

        return 0;
    }
}
