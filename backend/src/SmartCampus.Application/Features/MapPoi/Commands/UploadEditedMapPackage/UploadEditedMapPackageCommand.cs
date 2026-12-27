using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.UploadEditedMapPackage;

/// <summary>Tải bản chỉnh (ADR-0092 decision 4): the next version of the same area, from a ROBOT_SCAN or EDITED version.</summary>
public sealed record UploadEditedMapPackageCommand(Guid ActorUserId, Guid SourceMapVersionId, Guid RequestId, byte[] PackageBytes)
    : IPoiMutationCommand<MapVersionView>;
