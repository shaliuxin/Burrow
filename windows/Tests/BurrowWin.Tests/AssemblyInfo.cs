using Xunit;

// Localization tests flip the process-wide Loc state; keep the suite sequential
// so formatter tests that read Loc never observe another test's language.
[assembly: CollectionBehavior(DisableTestParallelization = true)]
