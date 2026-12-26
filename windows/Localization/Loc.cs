using System.Globalization;
using System.Reflection;
using System.Text.Json;

namespace BurrowWin.Localization;

/// <summary>
/// User-selectable language preference. <see cref="System"/> follows the
/// Windows display language; the other values force a specific language.
/// </summary>
public enum AppLanguage
{
    System,
    SimplifiedChinese,
    English
}

/// <summary>
/// Lightweight runtime localization layer. Strings live in embedded JSON
/// dictionaries (Strings.en.json / Strings.zh-Hans.json) and are resolved at
/// call time so a language switch only requires rebuilding the visual tree.
/// </summary>
public static class Loc
{
    public const string SystemCode = "system";
    public const string ChineseCode = "zh-Hans";
    public const string EnglishCode = "en";

    private static readonly object Sync = new();

    // Captured from the host process' pristine culture state the first time the
    // type is touched (i.e. before ApplyCultures overwrites the current thread's
    // culture), so "follow system" never reads back a language we applied.
    private static readonly string SystemLanguage = ResolveSystemLanguage();

    private static Dictionary<string, string>? _english;
    private static Dictionary<string, string>? _chinese;
    private static AppLanguage _preference = AppLanguage.System;
    private static string _effective = EnglishCode;

    /// <summary>Raised after the effective language changed at runtime.</summary>
    public static event EventHandler? LanguageChanged;

    public static AppLanguage Preference => _preference;

    public static string EffectiveLanguage => _effective;

    public static bool IsChinese => string.Equals(_effective, ChineseCode, StringComparison.Ordinal);

    public static string PreferenceCode => ToCode(_preference);

    public static string ToCode(AppLanguage language) => language switch
    {
        AppLanguage.SimplifiedChinese => ChineseCode,
        AppLanguage.English => EnglishCode,
        _ => SystemCode
    };

    public static AppLanguage ParsePreference(string? code)
    {
        var normalized = code?.Trim().ToLowerInvariant();
        return normalized switch
        {
            "zh" or "zh-cn" or "zh-hans" or "zh-hans-cn" or "zh-sg" or "chinese" => AppLanguage.SimplifiedChinese,
            "en" or "en-us" or "en-gb" or "english" => AppLanguage.English,
            _ => AppLanguage.System
        };
    }

    /// <summary>
    /// Initializes the language before any UI is created. Does not raise
    /// <see cref="LanguageChanged"/> because nothing is listening yet.
    /// </summary>
    public static void Initialize(AppLanguage preference)
    {
        EnsureLoaded();
        _preference = preference;
        _effective = ResolveEffective(preference);
        ApplyCultures();
    }

    /// <summary>
    /// Changes the preference at runtime. Returns true when the effective
    /// language changed (and <see cref="LanguageChanged"/> was raised).
    /// </summary>
    public static bool SetPreference(AppLanguage preference)
    {
        EnsureLoaded();
        var effective = ResolveEffective(preference);
        _preference = preference;
        var changed = !string.Equals(_effective, effective, StringComparison.Ordinal);
        _effective = effective;
        ApplyCultures();
        if (changed)
        {
            LanguageChanged?.Invoke(null, EventArgs.Empty);
        }

        return changed;
    }

    /// <summary>Re-detects the system language when the preference is System.</summary>
    public static bool RefreshFromSystem()
    {
        return _preference == AppLanguage.System && SetPreference(AppLanguage.System);
    }

    public static string ResolveEffective(AppLanguage preference)
    {
        return preference switch
        {
            AppLanguage.SimplifiedChinese => ChineseCode,
            AppLanguage.English => EnglishCode,
            _ => DetectSystemLanguage()
        };
    }

    /// <summary>
    /// Returns the language matching the Windows display language, captured once
    /// at startup. Chinese variants (Simplified or Traditional) use the bundled
    /// Simplified Chinese dictionary; every other language falls back to English.
    /// </summary>
    public static string DetectSystemLanguage()
    {
        return SystemLanguage;
    }

    /// <summary>Maps a culture name (e.g. "zh-CN", "en-US") to a bundled language code.</summary>
    public static string LanguageFromCultureName(string? cultureName)
    {
        if (string.IsNullOrWhiteSpace(cultureName))
        {
            return EnglishCode;
        }

        return cultureName.StartsWith("zh", StringComparison.OrdinalIgnoreCase) ? ChineseCode : EnglishCode;
    }

    private static string ResolveSystemLanguage()
    {
        foreach (var culture in CandidateCultures())
        {
            var name = culture.Name;
            if (!string.IsNullOrEmpty(name))
            {
                return LanguageFromCultureName(name);
            }
        }

        return EnglishCode;
    }

    private static IEnumerable<CultureInfo> CandidateCultures()
    {
        yield return CultureInfo.CurrentUICulture;
        yield return CultureInfo.InstalledUICulture;
        yield return CultureInfo.CurrentCulture;
    }

    private static void ApplyCultures()
    {
        try
        {
            var culture = new CultureInfo(_effective);
            CultureInfo.DefaultThreadCurrentUICulture = culture;
            CultureInfo.DefaultThreadCurrentCulture = culture;
            CultureInfo.CurrentUICulture = culture;
            CultureInfo.CurrentCulture = culture;
        }
        catch (CultureNotFoundException)
        {
            // Invariant / ICU-less hosts keep whatever culture they already had.
        }
    }

    /// <summary>Looks up a localized string for the effective language.</summary>
    public static string T(string key)
    {
        EnsureLoaded();
        var preferred = IsChinese ? _chinese! : _english!;
        if (preferred.TryGetValue(key, out var value))
        {
            return value;
        }

        if (_english!.TryGetValue(key, out var fallback))
        {
            return fallback;
        }

        return key;
    }

    /// <summary>Looks up a localized format string and applies arguments.</summary>
    public static string F(string key, params object?[] args)
    {
        return string.Format(CultureInfo.CurrentCulture, T(key), args);
    }

    /// <summary>Returns the localized string when the key exists, else the fallback.</summary>
    public static string TOr(string key, string fallback)
    {
        EnsureLoaded();
        var preferred = IsChinese ? _chinese! : _english!;
        if (preferred.TryGetValue(key, out var value))
        {
            return value;
        }

        if (_english!.TryGetValue(key, out var fallbackValue))
        {
            return fallbackValue;
        }

        return fallback;
    }

    private static void EnsureLoaded()
    {
        if (_english is not null && _chinese is not null)
        {
            return;
        }

        lock (Sync)
        {
            _english ??= LoadDictionary("Strings.en.json");
            _chinese ??= LoadDictionary("Strings.zh-Hans.json");
        }
    }

    private static string? ResolveResourceName(Assembly assembly, string fileName)
    {
        var exact = $"BurrowWin.Localization.{fileName}";
        var names = assembly.GetManifestResourceNames();
        if (names.Contains(exact))
        {
            return exact;
        }

        // Test/linked compilations may prefix the logical name with the project
        // namespace; fall back to a suffix match on the file name.
        return names.FirstOrDefault(name =>
            name.EndsWith("." + fileName, StringComparison.OrdinalIgnoreCase) ||
            name.EndsWith(fileName, StringComparison.OrdinalIgnoreCase));
    }

    private static Dictionary<string, string> LoadDictionary(string fileName)
    {
        var assembly = typeof(Loc).GetTypeInfo().Assembly;
        var resourceName = ResolveResourceName(assembly, fileName);
        using var stream = resourceName is null ? null : assembly.GetManifestResourceStream(resourceName);
        if (stream is null)
        {
            return new Dictionary<string, string>(StringComparer.Ordinal);
        }

        try
        {
            return JsonSerializer.Deserialize<Dictionary<string, string>>(stream, new JsonSerializerOptions
            {
                ReadCommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true
            }) ?? new Dictionary<string, string>(StringComparer.Ordinal);
        }
        catch (JsonException)
        {
            return new Dictionary<string, string>(StringComparer.Ordinal);
        }
    }
}
