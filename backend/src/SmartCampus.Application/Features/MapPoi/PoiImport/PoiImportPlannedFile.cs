using System.Security.Cryptography;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>Verified: the file asked for PASS and the robot is ready on the map (ADR-0066); otherwise it waits in the queue.</summary>
internal sealed record PoiImportPlannedFile(
    PoiImportParsedFile File, decimal? X, decimal? Y, decimal? Yaw, string? Action, string? ErrorCode, string? ErrorMessage,
    PoiImportReceipt? PriorReceipt, PoiProposal? Proposal, bool Verified = false)
{
    public string FileSha256 => Convert.ToHexString(File.Sha256).ToLowerInvariant();

    public PoiImportPreviewFile ToPreview() => new(File.Source.FileName, FileSha256, File.Capture?.Id, File.Capture?.Name,
        X, Y, Yaw, File.Capture is null ? null : PriorReceipt?.Verified ?? Verified, Action, ErrorCode, ErrorMessage);
}
