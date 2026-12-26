namespace SmartCampus.Application.Features.FleetSync;

/// <summary>The robot page's "Bridge &lt;commit&gt;" (ADR-0096).</summary>
public sealed record BridgeVersionView(string? Commit, int? Build, DateTimeOffset? SeenAt, string Status, string? RequiredCommit, int? RequiredBuild);
