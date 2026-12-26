namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record PoiProposalDraft(
    Guid MapVersionId, string Name, string Purpose, string? Description,
    decimal X, decimal Y, decimal Yaw, string CameraPreset);
