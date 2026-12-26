using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>The robot a check run uses, or why none can.</summary>
public sealed record RobotRunChoice(Robot? Robot, RobotRunBlocker? Blocker)
{
    /// <summary>The chosen robot; otherwise the 409 with the blocker's code and message.</summary>
    public Robot Require() => Robot ?? throw new ConflictException(Blocker?.Message ?? "Không có robot sẵn sàng.",
        Blocker?.Code ?? RobotRunEligibility.NoReadyRobotCode);
}
