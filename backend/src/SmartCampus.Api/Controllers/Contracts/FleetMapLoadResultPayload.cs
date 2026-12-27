namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>ADR-0090 payload; NavUp is the first name of NavRunning, still read from robots that send only it.</summary>
public sealed record FleetMapLoadResultPayload(Guid? MapVersionId, string? PackageSha256, string? MapKey, string? FrameId, bool? NavUp = null,
    bool? NavRunning = null, bool? NavActive = null, string? LogTail = null);
