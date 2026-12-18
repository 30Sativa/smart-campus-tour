using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ChangePhysicalRobotMapAssignmentHandler(IRobotMapAssignmentManager manager)
    : IRequestHandler<ChangePhysicalRobotMapAssignmentCommand, RobotMapAssignmentView>
{
    public Task<RobotMapAssignmentView> Handle(ChangePhysicalRobotMapAssignmentCommand request, CancellationToken ct) =>
        manager.ChangeAsync(request.RobotId, request.ActorUserId, request.RequestId,
            request.ExpectedConfigVersion, request.MapVersionId, ct);
}
