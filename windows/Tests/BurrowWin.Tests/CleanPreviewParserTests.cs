using BurrowWin.Services;
using System.Globalization;
using Xunit;

namespace BurrowWin.Tests;

public sealed class CleanPreviewParserTests
{
    [Fact]
    public void Parse_ReturnsCategorizedItems_WithSizesAndCounts()
    {
        const string preview = """
            # Mole Cleanup Preview

            === Browser Caches ===
            C:\Users\me\AppData\Local\Cache  # 1.5GB, 12 items
            C:\Users\me\AppData\Local\Other  # 512KB

            === Developer Tools ===
            C:\Users\me\.npm  # 25MB, 4 items

            # Potential cleanup: 1.53GB
            # Items: 16
            """;

        var items = CleanPreviewParser.Parse(preview);

        Assert.Equal(3, items.Count);
        Assert.Equal("Browser Caches", items[0].Category);
        Assert.Equal(@"C:\Users\me\AppData\Local\Cache", items[0].Path);
        Assert.Equal("1.5GB", items[0].SizeText);
        Assert.Equal(1_610_612_736, items[0].SizeBytes);
        Assert.Equal(12, items[0].ItemCount);
        Assert.Equal("Developer Tools", items[2].Category);
        Assert.Equal(26_214_400, items[2].SizeBytes);
    }

    [Fact]
    public void Parse_IgnoresSummaryAndMalformedLines()
    {
        const string preview = """
            malformed
            # Items: 2
            === Empty ===
            === Valid ===
            C:\Temp\file.tmp  # 42KB
            """;

        var items = CleanPreviewParser.Parse(preview);

        var item = Assert.Single(items);
        Assert.Equal("Valid", item.Category);
        Assert.Equal(43_008, item.SizeBytes);
    }

    [Fact]
    public void Parse_UsesInvariantCultureForDecimalSizes()
    {
        var originalCulture = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
            const string preview = """
                === Browser Caches ===
                C:\Users\me\AppData\Local\Cache  # 1.5GB, 12 items
                """;

            var item = Assert.Single(CleanPreviewParser.Parse(preview));

            Assert.Equal(1_610_612_736, item.SizeBytes);
        }
        finally
        {
            CultureInfo.CurrentCulture = originalCulture;
        }
    }

    [Fact]
    public void Parse_MoleDryRunOutput_ExtractsSectionsItemsSizesAndCounts()
    {
        const string preview = "\u001b[1;35mClean Your Windows\u001b[0m\n" +
            "\u001b[33mDry Run Mode\u001b[0m - Preview only, no deletions\n" +
            "? Microsoft Windows 11 | Free space: 1.18TB\n" +
            "? User essentials\n" +
            "  \u2192 User temp files (>7d old) (21 items, 3.3MB dry)\n" +
            "Size                           3483323\n" +
            "Removed                        21\n" +
            "  \u2192 Icon cache (16KB dry)\n" +
            "  \u2192 npm cache\n" +
            "? Browser caches\n" +
            "  \u2192 Edge Cache (2 items, 379.6MB dry)\n" +
            "? Application caches\n" +
            "  ? Nothing to tidy\n" +
            "Dry run complete - no changes made\n";

        var items = CleanPreviewParser.Parse(preview);

        Assert.Equal(4, items.Count);
        Assert.Equal("User essentials", items[0].Category);
        Assert.Equal("User temp files (>7d old)", items[0].Path);
        Assert.Equal("3.3MB", items[0].SizeText);
        Assert.Equal((long)(3.3 * 1_048_576), items[0].SizeBytes);
        Assert.Equal(21, items[0].ItemCount);

        Assert.Equal("Icon cache", items[1].Path);
        Assert.Equal(16 * 1024, items[1].SizeBytes);
        Assert.Null(items[1].ItemCount);

        Assert.Equal("npm cache", items[2].Path);
        Assert.Equal(CleanPreviewParser.UnknownSizeText, items[2].SizeText);
        Assert.Equal(0, items[2].SizeBytes);
        Assert.Null(items[2].ItemCount);

        Assert.Equal("Browser caches", items[3].Category);
        Assert.Equal("Edge Cache", items[3].Path);
        Assert.Equal(2, items[3].ItemCount);
        Assert.Equal((long)(379.6 * 1_048_576), items[3].SizeBytes);
    }

    [Fact]
    public void Parse_MoleDryRunOutput_HandlesGameMediaSectionAndNoise()
    {
        const string preview = """
            Clean Your Windows
            ? Orphaned app data
              → Orphaned cache (3 items, 12KB dry)
            ? Game media (>90d old)
              → Game recordings (1 items, 2.0GB dry)
            ? System cleanup
              ● Requires administrator privileges
            """;

        var items = CleanPreviewParser.Parse(preview);

        Assert.Equal(2, items.Count);
        Assert.Equal("Game media (>90d old)", items[1].Category);
        Assert.Equal("Game recordings", items[1].Path);
        Assert.Equal((long)(2.0 * 1_073_741_824), items[1].SizeBytes);
    }
}
