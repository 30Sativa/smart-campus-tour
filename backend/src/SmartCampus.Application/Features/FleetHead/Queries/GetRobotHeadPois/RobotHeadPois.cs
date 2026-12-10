using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.FleetHead.Queries.GetRobotHeadPois;

/// <param name="AutoMotion">True when <c>FleetHead:Enabled</c> and the head mode (the running Tour's, or
/// <c>FleetHead:DefaultMode</c> without one) is AUTO: only then may the robot turn the head by itself.</param>
public sealed record RobotHeadPois(string Source, Guid? TourId, Guid? MapVersionId, string Mode, bool AutoMotion,
    IReadOnlyList<RobotHeadPoi> Pois);
