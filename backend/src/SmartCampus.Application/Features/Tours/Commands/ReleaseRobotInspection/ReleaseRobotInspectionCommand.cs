using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.ReleaseRobotInspection;

public sealed record ReleaseRobotInspectionCommand(Guid RobotId, Guid Actor, ReleaseRobotInspectionRequest Request)
    : ITourMutationCommand<ReleaseRobotInspectionResult>, IStaffNoticeCommand;
