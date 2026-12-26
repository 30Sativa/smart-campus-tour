namespace SmartCampus.Application.Features.Mapping.Commands.UploadScannedMapPackage;

/// <summary>
/// <paramref name="Version"/> on success. A refused package still commits the session as FAILED, so the refusal comes back
/// as <paramref name="ErrorCode"/>/<paramref name="ErrorMessage"/> and the controller answers it after the commit.
/// </summary>
public sealed record UploadScannedMapPackageResult(ScannedMapVersion? Version, string? ErrorCode = null, string? ErrorMessage = null);
