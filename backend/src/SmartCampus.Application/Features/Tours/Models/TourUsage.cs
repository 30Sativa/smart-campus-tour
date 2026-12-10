using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

public sealed record TourUsage(bool HasRegistrations, bool HasAllowedBranches, bool HasOperationalHistory, bool HasRobotOwnership)
{
    public bool LocksScheduleAndRoute => HasRegistrations || HasAllowedBranches || HasOperationalHistory || HasRobotOwnership;
}
