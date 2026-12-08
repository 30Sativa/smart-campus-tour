using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RobotMapAssignmentView(Guid Id, string RobotCode, Guid? AssignedMapVersionId,
    string? AssignedAreaName, int? AssignedVersionNumber, string? AssignedMapKey, string? AssignedFrameId,
    DateTimeOffset? MapAssignedAt, string? MapAssignedByName, string RowVersion,
    IReadOnlyList<RobotAffectedTour> AffectedTours);
