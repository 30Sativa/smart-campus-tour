using SmartCampus.Application.Features.Routes;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0076 (FR-29): a narration's length is estimated from its text at Routes:NarrationCharsPerSecond.</summary>
public sealed class NarrationEstimateTests
{
    [Fact]
    public void TheDefaultPace_IsTenCharactersPerSecond_RoundedUp()
    {
        var rules = new RouteRuleSettings(null, null);
        Assert.Equal(10m, rules.NarrationCharsPerSecond);
        Assert.Equal(1, rules.EstimateNarrationSeconds("a"));
        Assert.Equal(30, rules.EstimateNarrationSeconds(new string('a', 300)));
        Assert.Equal(31, rules.EstimateNarrationSeconds(new string('a', 301)));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   \n\t ")]
    public void NoText_HasNoEstimate(string? text)
    {
        // A stop with nothing to read is never refused for its narration (decision recorded in ADR-0076).
        Assert.Null(new RouteRuleSettings(null, null).EstimateNarrationSeconds(text));
        Assert.Equal(0, RouteRuleSettings.NarrationCharacters(text));
    }

    [Fact]
    public void Characters_AreCountedInNfc_WithoutSurroundingSpace()
    {
        // "Thư viện" typed with combining marks (NFD) counts the same as the composed form the web sends.
        var composed = "Thư viện";
        var decomposed = composed.Normalize(System.Text.NormalizationForm.FormD);
        Assert.NotEqual(composed.Length, decomposed.Length);
        Assert.Equal(8, RouteRuleSettings.NarrationCharacters($"  {decomposed}\n"));
        Assert.Equal(8, RouteRuleSettings.NarrationCharacters(composed));
    }

    [Fact]
    public void AConfiguredPace_ChangesTheEstimate()
    {
        var slower = new RouteRuleSettings(null, null, 5m);
        Assert.Equal(60, slower.EstimateNarrationSeconds(new string('a', 300)));
        Assert.Equal(3, new RouteRuleSettings(null, null, 12.5m).EstimateNarrationSeconds(new string('a', 26)));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(51)]
    public void AnUnusablePace_FailsAtStartup(double pace) =>
        Assert.Throws<InvalidOperationException>(() => new RouteRuleSettings(null, null, (decimal)pace));
}
