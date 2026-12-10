using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RobotLifecycleResult(Guid Id, string RobotCode, DateTimeOffset? DeactivatedAt, string? DeactivationReason,
    string RowVersion, IReadOnlyList<RobotAffectedTour> AffectedTours);
