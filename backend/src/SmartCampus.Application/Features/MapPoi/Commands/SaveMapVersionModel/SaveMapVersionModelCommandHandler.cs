using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.SaveMapVersionModel;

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
