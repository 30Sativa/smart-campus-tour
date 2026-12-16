using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands;

/// <summary>The scanned package from the robot (robot credential); <paramref name="RobotCode"/> comes from robot authentication.</summary>
public sealed record UploadScannedMapPackageCommand(string RobotCode, Guid MappingSessionId, byte[] PackageBytes)
    : ITourMutationCommand<UploadScannedMapPackageResult>;

/// <summary>
/// <paramref name="Version"/> on success. A refused package still commits the session as FAILED, so the refusal comes back
/// as <paramref name="ErrorCode"/>/<paramref name="ErrorMessage"/> and the controller answers it after the commit.
/// </summary>
public sealed record UploadScannedMapPackageResult(ScannedMapVersion? Version, string? ErrorCode = null, string? ErrorMessage = null);

public sealed record ScannedMapVersion(Guid MapVersionId, string Sha256, string AreaKey, int VersionNumber,
    int? ReplacedVersionNumber = null, string? ReassignedRobotCode = null);

public sealed class UploadScannedMapPackageCommandValidator : AbstractValidator<UploadScannedMapPackageCommand>
{
    public UploadScannedMapPackageCommandValidator()
    {
        RuleFor(c => c.RobotCode).NotEmpty();
        RuleFor(c => c.MappingSessionId).NotEmpty();
        RuleFor(c => c.PackageBytes).NotEmpty().Must(bytes => bytes.Length <= MapPackageValidator.MaxPackageBytes)
            .WithMessage($"Map package must not exceed {MapPackageValidator.MaxPackageBytes} bytes.");
    }
}

/// <summary>
/// ADR-0092 decision 9: the robot's package for a SAVING session of its own becomes the next version of the session's area,
/// Source ROBOT_SCAN, uploaded by the Technical Staff who started the scan. Usable at once, like a manual upload; the package
/// duplicate rules are unchanged. The session completes and the robot leaves MAPPING.
/// </summary>
public sealed class UploadScannedMapPackageCommandHandler(IMappingSessionRepository sessions, IMapVersionRepository maps,
    MappingSessionLifecycle lifecycle, IMappingPreviewStore previews, MappingEventQueue events, TimeProvider clock)
    : IRequestHandler<UploadScannedMapPackageCommand, UploadScannedMapPackageResult>
{
    public const string NotSavingCode = "MAPPING_SESSION_NOT_SAVING";
    /// <summary>ADR-0101: the robot that scanned took its own new version because nothing else held the area.</summary>
    public const string AutoAssignAuditAction = "ROBOT_MAP_ASSIGNED_AFTER_SCAN";

    public async Task<UploadScannedMapPackageResult> Handle(UploadScannedMapPackageCommand command, CancellationToken ct)
    {
        var robot = await sessions.FindPhysicalRobotByCodeAsync(command.RobotCode, ct);
        var probe = await sessions.ReadAsync(command.MappingSessionId, ct);
        if (robot is null || probe is null || probe.RobotId != robot.Id)
            throw new NotFoundException("Không tìm thấy phiên quét của robot này.", ReceiveMappingPreviewCommandHandler.NotFoundCode);

        // Same order as Technical Staff mapping commands: area, robot, session.
        var area = await maps.LockAreaAsync(probe.AreaKey, ct)
            ?? throw new NotFoundException("Không tìm thấy khu vực của phiên quét.", "MAP_AREA_NOT_FOUND");
        await sessions.LockRobotAsync(robot.Id, ct);
        var session = await sessions.LockAsync(command.MappingSessionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên quét của robot này.", ReceiveMappingPreviewCommandHandler.NotFoundCode);
        var sha = System.Security.Cryptography.SHA256.HashData(command.PackageBytes);

        // A retry of the upload that already completed the session gets the same answer.
        if (session.State == MappingSessionStates.Completed && session.ResultMapVersionId is { } doneId &&
            await maps.FindMapVersionAsync(doneId, includePackage: false, ct) is { } done && done.PackageSha256.AsSpan().SequenceEqual(sha))
            return new(new(done.Id, Convert.ToHexStringLower(done.PackageSha256), done.AreaKey, done.VersionNumber));
        if (session.State != MappingSessionStates.Saving)
            throw new ConflictException("Phiên quét không chờ gói bản đồ (đã hủy, lỗi hoặc chưa bấm Kết thúc).", NotSavingCode);

        var now = clock.GetUtcNow();
        // A retired area takes no new version (ADR-0097); retire refuses while a scan runs, so this catches a session that
        // outlived a retire made before that rule. The session fails like any refused package.
        if (await sessions.IsAreaRetiredAsync(area.AreaKey, ct))
        {
            var message = $"{area.DisplayName}: {MappingErrorCodes.AreaRetiredMessage}";
            await lifecycle.CloseAsync(session, MappingSessionStates.Failed, MappingEndReasons.AreaRetired, message, null, now, ct);
            return new(null, MappingErrorCodes.AreaRetired, message);
        }
        ValidatedMapPackage package;
        try
        {
            package = MapPackageValidator.Validate(command.PackageBytes);
        }
        catch (ValidationException exception)
        {
            var message = exception.Errors.FirstOrDefault()?.ErrorMessage ?? "Gói bản đồ không hợp lệ.";
            await lifecycle.CloseAsync(session, MappingSessionStates.Failed, MappingEndReasons.PackageInvalid, message, null, now, ct);
            return new(null, MappingErrorCodes.PackageInvalid, message);
        }
        try
        {
            await MapVersionCreator.EnsureNotDuplicateAsync(maps, area, package.Sha256, ct);
        }
        catch (ConflictException exception) when (exception.Code == MapVersionCreator.DuplicateCode)
        {
            await lifecycle.CloseAsync(session, MappingSessionStates.Failed, MappingEndReasons.PackageDuplicate, exception.Message, null, now, ct);
            return new(null, MapVersionCreator.DuplicateCode, exception.Message);
        }

        var requestHash = RequestPayloadHash.Compute(new { session.AreaKey, MappingSessionId = session.Id, Sha256 = Convert.ToHexString(package.Sha256) });
        var version = await MapVersionCreator.CreateAsync(maps, area, package, command.PackageBytes, requestHash,
            session.StartedByUserId, session.Id, now,
            new MapVersionOrigin(MapVersionSources.RobotScan, ScannedByRobotId: robot.Id, ScanStartedAt: session.StartedAt, ScanEndedAt: now),
            "MAP_VERSION_SCANNED", ct);
        await sessions.FlushAsync(ct);
        var replacement = await UncheckedMapVersionReplacer.ApplyAsync(
            maps, area, version, session.StartedByUserId, now, ct,
            preferredRobotId: session.ReassignRobotAfterSave ? robot.Id : null,
            preferredOldMapVersionId: session.ReassignRobotAfterSave ? session.ReplacedMapVersionId : null);
        var takenByRobotCode = replacement?.RobotCode;
        // ADR-0101: nothing replaced, so the area uses its newest scan at once when the scanning robot is free and no robot
        // holds the area. The session view and the lifecycle (LoadMap after StopMapping closes) read that from the robot's
        // assignment: ReassignRobotAfterSave is insert-only for the runtime login, so writing it here fails the whole save.
        if (replacement is null)
            takenByRobotCode = await maps.AssignScannedVersionToFreeRobotAsync(robot.Id, version, session.StartedByUserId, now, ct);
        session.Complete(version.Id, now);
        previews.Remove(session.Id);
        sessions.AddAuditLog(new AuditLog
        {
            RobotId = robot.Id, EntityType = "MappingSession", EntityId = session.Id.ToString("D"), Action = "MAPPING_SESSION_COMPLETED",
            ResultCode = "SUCCESS", OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { session.AreaKey, mapVersionId = version.Id, version.VersionNumber, robot.RobotCode, replacement, assignedRobotCode = takenByRobotCode })
        });
        events.Completed(session.Id, version.Id);
        events.SessionUpdated(session.Id, session.State);
        return new(new(version.Id, Convert.ToHexStringLower(version.PackageSha256), version.AreaKey, version.VersionNumber,
            replacement?.ReplacedVersionNumber, takenByRobotCode));
    }
}
