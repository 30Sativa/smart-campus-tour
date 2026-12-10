using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ChangePhysicalRobotMapAssignmentCommand(Guid RobotId, Guid ActorUserId, Guid RequestId,
    string ExpectedRowVersion, Guid? MapVersionId) : ICommand<RobotMapAssignmentView>;
