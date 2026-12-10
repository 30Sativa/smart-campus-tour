using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>ADR-0085: the display name changes at any time; the robot code never does.</summary>
public sealed record RenamePhysicalRobotRequest(Guid RequestId, string ExpectedRowVersion, string DisplayName);
