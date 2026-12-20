using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>ADR-0100 decision 3: signs one direct upload of a .glb for a map version that is not retired.</summary>
public sealed record GetMapModelUploadQuery(Guid MapVersionId) : IQuery<MapModelUploadTicket>;

public sealed class GetMapModelUploadQueryHandler(IMapVersionRepository maps, CloudinarySettings settings, TimeProvider clock)
    : IRequestHandler<GetMapModelUploadQuery, MapModelUploadTicket>
{
    public async Task<MapModelUploadTicket> Handle(GetMapModelUploadQuery request, CancellationToken cancellationToken)
    {
        var map = await maps.FindMapVersionAsync(request.MapVersionId, includePackage: false, cancellationToken)
            ?? throw new NotFoundException("Map version", request.MapVersionId);
        if (map.RetiredAt is not null)
            throw new ConflictException(MapRetirement.RetiredMessage, MapRetirement.RetiredCode);
        if (!settings.Enabled)
            throw new ServiceUnavailableException("Máy chủ chưa cấu hình Cloudinary nên chưa tải được mô hình 3D.", MapModelCodes.UploadUnavailable);
        var publicId = MapVersionModels.PublicIdFor(Guid.NewGuid());
        return new MapModelUploadTicket(
            $"https://api.cloudinary.com/v1_1/{settings.CloudName}/image/upload",
            MapVersionModels.UploadFields(settings, publicId, clock.GetUtcNow()),
            MapVersionModels.StoredUrl(settings.CloudName!, publicId),
            MapVersionModels.MaxBytes,
            MapVersionModels.BudgetBytes);
    }
}

/// <summary>
/// ADR-0100 decision 5: attaches a model and its fit to a map version that is not retired, replacing the active one in
/// the same transaction. Idempotent on (actor, RequestId).
/// </summary>
public sealed record SaveMapVersionModelCommand(Guid ActorUserId, Guid MapVersionId, SaveMapVersionModelRequest Request)
    : IPoiMutationCommand<MapVersionModelView>;

public sealed class SaveMapVersionModelCommandValidator : AbstractValidator<SaveMapVersionModelCommand>
{
    public SaveMapVersionModelCommandValidator()
    {
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.MapVersionId).NotEmpty();
        RuleFor(command => command.Request).NotNull();
        When(command => command.Request is not null, () =>
        {
            RuleFor(command => command.Request.RequestId).NotEmpty();
            RuleFor(command => command.Request.ModelUrl).NotEmpty().MaximumLength(500);
            RuleFor(command => command.Request.Sha256).Must(sha => sha is { Length: 64 } && sha.All(Uri.IsHexDigit))
                .WithMessage("SHA-256 của file phải là 64 ký tự hex.");
            RuleFor(command => command.Request.SizeBytes).InclusiveBetween(1, MapVersionModels.MaxBytes)
                .WithMessage($"File mô hình phải từ 1 byte đến {MapVersionModels.MaxBytes / 1024 / 1024} MB.");
            RuleFor(command => command.Request.FitMethod).Must(fit => fit is MapVersionModels.Identity or MapVersionModels.Landmarks)
                .WithMessage("Cách khớp phải là IDENTITY hoặc LANDMARKS.");
            RuleFor(command => command.Request.Landmarks).Must(landmarks => landmarks is null || landmarks.Count == 0)
                .When(command => command.Request.FitMethod == MapVersionModels.Identity)
                .WithMessage("Khớp IDENTITY không nhận điểm mốc.");
            RuleFor(command => command.Request.Landmarks).NotEmpty()
                .When(command => command.Request.FitMethod == MapVersionModels.Landmarks)
                .WithMessage("Khớp LANDMARKS cần các cặp điểm mốc.");
            RuleFor(command => command.Request.Z0).Must(z => double.IsFinite(z) && Math.Abs(z) <= MapVersionModels.MaxZ0Meters)
                .WithMessage($"Dời Z phải trong khoảng ±{MapVersionModels.MaxZ0Meters} m.");
        });
    }
}

public sealed class SaveMapVersionModelCommandHandler(IMapVersionRepository maps, IMapVersionModelRepository models,
    CloudinarySettings settings, TimeProvider clock)
    : IRequestHandler<SaveMapVersionModelCommand, MapVersionModelView>
{
    public async Task<MapVersionModelView> Handle(SaveMapVersionModelCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var url = request.ModelUrl.Trim();
        var sha = Convert.FromHexString(request.Sha256);
        var landmarks = request.FitMethod == MapVersionModels.Landmarks ? request.Landmarks : null;
        var landmarksJson = MapVersionModels.WriteLandmarks(landmarks);

        // A retry of a save that already committed returns it, even if it was replaced since.
        if (await models.FindByRequestAsync(command.ActorUserId, request.RequestId, cancellationToken) is { } earlier)
        {
            if (earlier.MapVersionId != command.MapVersionId || earlier.ModelUrl != url || earlier.SizeBytes != request.SizeBytes
                || earlier.FitMethod != request.FitMethod || earlier.LandmarksJson != landmarksJson || earlier.Z0 != request.Z0
                || !CryptographicOperations.FixedTimeEquals(earlier.ModelSha256, sha))
                throw new ConflictException("This request ID was already used with different content.", "IDEMPOTENCY_CONFLICT");
            return MapVersionModels.ToView(earlier);
        }

        if (!settings.Enabled)
            throw new ServiceUnavailableException("Máy chủ chưa cấu hình Cloudinary nên chưa nhận mô hình 3D.", MapModelCodes.UploadUnavailable);
        if (!MapVersionModels.IsStoredUrl(settings.CloudName!, url))
            throw new ValidationException([new ValidationFailure("modelUrl",
                "Mô hình phải là file .glb đã tải lên thư mục mô hình bản đồ trên Cloudinary của hệ thống.") { ErrorCode = MapModelCodes.UrlInvalid }]);
        var fit = landmarks is null ? MapModelFit.Identity : MapModelFit.Solve(landmarks);

        // The same lock retire and reopen take: a save either commits before a retirement or sees it.
        await maps.LockMapPreparationStateAsync(command.MapVersionId, cancellationToken);
        var (found, retiredAt) = await maps.LockMapVersionRowAsync(command.MapVersionId, cancellationToken);
        if (!found) throw new NotFoundException("Map version", command.MapVersionId);
        if (retiredAt is not null) throw new ConflictException(MapRetirement.RetiredMessage, MapRetirement.RetiredCode);

        var now = clock.GetUtcNow();
        var replaced = await models.MarkActiveRemovedAsync(command.MapVersionId, command.ActorUserId, now, cancellationToken);
        var model = new MapVersionModel
        {
            Id = Guid.NewGuid(),
            MapVersionId = command.MapVersionId,
            ModelUrl = url,
            ModelSha256 = sha,
            SizeBytes = request.SizeBytes,
            FitMethod = request.FitMethod,
            Theta = fit.Theta,
            Scale = fit.Scale,
            X0 = fit.X0,
            Y0 = fit.Y0,
            Z0 = request.Z0,
            LandmarksJson = landmarksJson,
            MedianResidualMeters = fit.MedianResidualMeters,
            MaxResidualMeters = fit.MaxResidualMeters,
            UploadedByUserId = command.ActorUserId,
            UploadRequestId = request.RequestId,
            UploadedAt = now,
        };
        models.Add(model);
        models.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = MapModelCodes.SavedAudit,
            EntityType = "MapVersion",
            EntityId = command.MapVersionId.ToString("D"),
            ResultCode = replaced > 0 ? "REPLACED" : "SAVED",
            DataJson = JsonSerializer.Serialize(new
            {
                modelId = model.Id, url, request.SizeBytes, fitMethod = request.FitMethod, fit.Theta, fit.Scale, fit.X0, fit.Y0,
                z0 = request.Z0, fit.MedianResidualMeters, fit.MaxResidualMeters
            }),
            OccurredAt = now
        });
        return MapVersionModels.ToView(model);
    }
}

/// <summary>ADR-0100 decision 5: removes the active model of a map version; the row stays for audit. Removing none is a no-op.</summary>
public sealed record RemoveMapVersionModelCommand(Guid ActorUserId, Guid MapVersionId) : IPoiMutationCommand<MapVersionModelRemoval>;

public sealed class RemoveMapVersionModelCommandHandler(IMapVersionRepository maps, IMapVersionModelRepository models, TimeProvider clock)
    : IRequestHandler<RemoveMapVersionModelCommand, MapVersionModelRemoval>
{
    public async Task<MapVersionModelRemoval> Handle(RemoveMapVersionModelCommand command, CancellationToken cancellationToken)
    {
        await maps.LockMapPreparationStateAsync(command.MapVersionId, cancellationToken);
        var (found, _) = await maps.LockMapVersionRowAsync(command.MapVersionId, cancellationToken);
        if (!found) throw new NotFoundException("Map version", command.MapVersionId);
        var now = clock.GetUtcNow();
        var removed = await models.MarkActiveRemovedAsync(command.MapVersionId, command.ActorUserId, now, cancellationToken);
        if (removed > 0)
            models.AddAuditLog(new AuditLog
            {
                ActorUserId = command.ActorUserId,
                Action = MapModelCodes.RemovedAudit,
                EntityType = "MapVersion",
                EntityId = command.MapVersionId.ToString("D"),
                ResultCode = "REMOVED",
                OccurredAt = now
            });
        return new MapVersionModelRemoval(command.MapVersionId, removed > 0);
    }
}
