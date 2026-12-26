using System.Globalization;
using System.Text.Json;
using BurrowWin.Localization;
using BurrowWin.Models;
using Xunit;

namespace BurrowWin.Tests;

public sealed class LocalizationTests
{
    private static Dictionary<string, string> LoadDictionary(string fileName)
    {
        var assembly = typeof(Loc).Assembly;
        using var stream = assembly.GetManifestResourceStream($"BurrowWin.Localization.{fileName}");
        Assert.NotNull(stream);
        var dictionary = JsonSerializer.Deserialize<Dictionary<string, string>>(stream!);
        Assert.NotNull(dictionary);
        return dictionary!;
    }

    private static void RunWithRestoredLoc(Action body)
    {
        var originalUi = CultureInfo.CurrentUICulture;
        var originalCulture = CultureInfo.CurrentCulture;
        try
        {
            body();
        }
        finally
        {
            Loc.Initialize(AppLanguage.English);
            CultureInfo.DefaultThreadCurrentUICulture = null;
            CultureInfo.DefaultThreadCurrentCulture = null;
            CultureInfo.CurrentUICulture = originalUi;
            CultureInfo.CurrentCulture = originalCulture;
        }
    }

    [Theory]
    [InlineData("zh", AppLanguage.SimplifiedChinese)]
    [InlineData("zh-CN", AppLanguage.SimplifiedChinese)]
    [InlineData("zh-Hans", AppLanguage.SimplifiedChinese)]
    [InlineData("zh-hans-cn", AppLanguage.SimplifiedChinese)]
    [InlineData("zh-SG", AppLanguage.SimplifiedChinese)]
    [InlineData("Chinese", AppLanguage.SimplifiedChinese)]
    [InlineData("en", AppLanguage.English)]
    [InlineData("en-US", AppLanguage.English)]
    [InlineData("EN-gb", AppLanguage.English)]
    [InlineData("english", AppLanguage.English)]
    [InlineData("system", AppLanguage.System)]
    [InlineData("fr-FR", AppLanguage.System)]
    [InlineData("", AppLanguage.System)]
    [InlineData(null, AppLanguage.System)]
    public void ParsePreference_MapsCodesToLanguages(string? code, AppLanguage expected)
    {
        Assert.Equal(expected, Loc.ParsePreference(code));
    }

    [Theory]
    [InlineData("zh-CN", "zh-Hans")]
    [InlineData("zh-TW", "zh-Hans")]
    [InlineData("zh-Hans", "zh-Hans")]
    [InlineData("en-US", "en")]
    [InlineData("ja-JP", "en")]
    [InlineData("", "en")]
    [InlineData(null, "en")]
    public void LanguageFromCultureName_FollowsDisplayLanguage(string? cultureName, string expected)
    {
        Assert.Equal(expected, Loc.LanguageFromCultureName(cultureName));
    }

    [Fact]
    public void BundledDictionaries_HaveIdenticalNonEmptyKeys()
    {
        var english = LoadDictionary("Strings.en.json");
        var chinese = LoadDictionary("Strings.zh-Hans.json");

        Assert.True(english.Count > 300, "expected a full dictionary");
        Assert.Equal(english.Keys.OrderBy(k => k), chinese.Keys.OrderBy(k => k));
        Assert.All(english, pair => Assert.False(string.IsNullOrWhiteSpace(pair.Value), $"empty en value for {pair.Key}"));
        Assert.All(chinese, pair => Assert.False(string.IsNullOrWhiteSpace(pair.Value), $"empty zh value for {pair.Key}"));
    }

    [Fact]
    public void Initialize_ResolvesEveryKeyFromTheActiveDictionary()
    {
        RunWithRestoredLoc(() =>
        {
            var english = LoadDictionary("Strings.en.json");
            var chinese = LoadDictionary("Strings.zh-Hans.json");

            Loc.Initialize(AppLanguage.SimplifiedChinese);
            Assert.Equal("zh-Hans", Loc.EffectiveLanguage);
            Assert.True(Loc.IsChinese);
            foreach (var pair in chinese)
            {
                Assert.Equal(pair.Value, Loc.T(pair.Key));
            }

            Loc.Initialize(AppLanguage.English);
            Assert.Equal("en", Loc.EffectiveLanguage);
            Assert.False(Loc.IsChinese);
            foreach (var pair in english)
            {
                Assert.Equal(pair.Value, Loc.T(pair.Key));
            }
        });
    }

    [Fact]
    public void DetectSystemLanguage_IsStableWhenThePreferredLanguageChanges()
    {
        RunWithRestoredLoc(() =>
        {
            var detected = Loc.DetectSystemLanguage();
            Assert.Contains(detected, new[] { Loc.ChineseCode, Loc.EnglishCode });

            Loc.Initialize(AppLanguage.SimplifiedChinese);
            Assert.Equal(detected, Loc.DetectSystemLanguage());
            Assert.Equal(detected, Loc.ResolveEffective(AppLanguage.System));

            Loc.Initialize(AppLanguage.English);
            Assert.Equal(detected, Loc.DetectSystemLanguage());
            Assert.Equal(detected, Loc.ResolveEffective(AppLanguage.System));
        });
    }

    [Fact]
    public void SetPreference_RaisesLanguageChangedOnlyWhenTheEffectiveLanguageChanges()
    {
        RunWithRestoredLoc(() =>
        {
            Loc.Initialize(AppLanguage.English);
            var raised = 0;
            EventHandler handler = (_, _) => raised++;
            Loc.LanguageChanged += handler;
            try
            {
                Assert.False(Loc.SetPreference(AppLanguage.English));
                Assert.Equal(0, raised);

                Assert.True(Loc.SetPreference(AppLanguage.SimplifiedChinese));
                Assert.Equal(1, raised);
                Assert.True(Loc.IsChinese);

                Assert.False(Loc.SetPreference(AppLanguage.SimplifiedChinese));
                Assert.Equal(1, raised);

                Assert.True(Loc.SetPreference(AppLanguage.English));
                Assert.Equal(2, raised);
                Assert.False(Loc.IsChinese);
            }
            finally
            {
                Loc.LanguageChanged -= handler;
            }
        });
    }

    [Fact]
    public void Format_UsesArgumentsAndMissingKeysFallBackToTheKey()
    {
        RunWithRestoredLoc(() =>
        {
            Loc.Initialize(AppLanguage.English);
            Assert.Equal("Follow system (English)", Loc.F("Lang_FollowSystem", "English"));
            Assert.Equal("__missing_key__", Loc.T("__missing_key__"));
            Assert.Equal("fallback", Loc.TOr("__missing_key__", "fallback"));

            Loc.Initialize(AppLanguage.SimplifiedChinese);
            Assert.Equal("跟随系统（English）", Loc.F("Lang_FollowSystem", "English"));
            Assert.Equal("简体中文", Loc.T("Lang_SystemName_zh"));
        });
    }

    [Fact]
    public void Labels_MapTokensAndFallBackToRawValues()
    {
        RunWithRestoredLoc(() =>
        {
            Loc.Initialize(AppLanguage.SimplifiedChinese);
            Assert.Equal("已移入回收站", LocLabels.StatusLabel(SafeDeletionStatus.Recycled));
            Assert.Equal("注册表（64 位）", LocLabels.SourceLabel("Registry"));
            Assert.Equal("安装位置", LocLabels.LeftoverCategoryLabel("Install location"));
            Assert.Equal("MSI 安装包", LocLabels.InstallerKindLabel("MSI installer"));
            Assert.Equal("custom-kind", LocLabels.InstallerKindLabel("custom-kind"));
            Assert.Equal("unknown-source", LocLabels.SourceLabel("unknown-source"));
            Assert.Equal("custom-op", LocLabels.OperationLabel("custom-op"));
            Assert.Equal(Loc.T("Dash_HealthGood"), LocLabels.HealthLabel(95));
            Assert.Equal(Loc.T("Dash_HealthWatch"), LocLabels.HealthLabel(70));
            Assert.Equal(Loc.T("Dash_HealthBusy"), LocLabels.HealthLabel(20));
        });
    }

    [Theory]
    [InlineData("zh-CN", "zh-Hans")]
    [InlineData("zh-Hans", "zh-Hans")]
    [InlineData("EN", "en")]
    [InlineData("en-US", "en")]
    [InlineData("fr-FR", "system")]
    [InlineData("", "system")]
    [InlineData(null, "system")]
    public void BurrowSettings_NormalizeCanonicalizesLanguage(string? input, string expected)
    {
        var normalized = BurrowSettings.Normalize(new BurrowSettings { Language = input! });
        Assert.Equal(expected, normalized.Language);
    }

    [Fact]
    public void BurrowSettings_DefaultLanguageIsSystem()
    {
        Assert.Equal("system", new BurrowSettings().Language);
    }
}
