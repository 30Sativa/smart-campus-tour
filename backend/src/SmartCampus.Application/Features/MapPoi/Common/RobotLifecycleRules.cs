using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Common;

public static class RobotLifecycleRules
{
    public const string DeactivatedCode = "ROBOT_DEACTIVATED";

    public static void EnsureActive(Robot robot)
    {
        if (robot.IsDeactivated)
            throw new ConflictException($"Robot {robot.RobotCode} đã ngừng sử dụng.", DeactivatedCode);
    }
}
