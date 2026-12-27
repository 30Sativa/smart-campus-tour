namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetLoadMapCommand(Guid CommandId, string Kind, Guid? MapVersionId, string? MapKey, string? FrameId, string? PackageSha256, DateTimeOffset IssuedAt);
