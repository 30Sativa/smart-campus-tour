using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence.Internal;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>
/// ADR-0066 round 5: a robot whose <see cref="Robot.CurrentTourId"/> names a RUNNING Tour keeps its map, its activation and
/// its key until that Tour ends, so the Tour never stops halfway. A robot held for inspection after its Tour ended is not
/// running. Stopping dispatch and revoking the key are never refused (ADR-0049).
/// </summary>
internal static class RobotRunningTour
{
    public const string Code = "ROBOT_IN_RUNNING_TOUR";
    public const string ChangeMap = "đổi bản đồ";
    public const string Deactivate = "ngừng sử dụng";
    public const string ChangeKey = "đổi khóa";

    /// <summary>A fresh read, taken after the robot deployment lock that Start holds while it claims the robot.</summary>
    public static async Task EnsureNoneAsync(ApplicationDbContext db, Guid robotId, string robotCode, string change,
        CancellationToken cancellationToken)
    {
        var tour = await db.Robots.AsNoTracking()
            .Where(r => r.Id == robotId && r.CurrentTour != null && r.CurrentTour.State == "RUNNING")
            .Select(r => r.CurrentTour!.Name).FirstOrDefaultAsync(cancellationToken);
        if (tour is not null)
            throw new ConflictException(
                $"Robot {robotCode} đang chạy Tour {tour}. Kết thúc Tour (hoặc kết thúc sớm) rồi mới {change}.", Code,
                blockers: [new ConflictBlocker("TOUR", tour)]);
    }
}
