using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.FleetHead.Queries.GetRobotHeadPois;

/// <summary>
/// ADR-0045 addendum 14/11/2026: the robot reads its POIs and their camera presets, then turns the head by itself when
/// Nav2 reaches one (docs/contracts/fleet-head/v1, <c>GET /api/fleet/head/v1/pois</c>).
/// </summary>
public sealed record GetRobotHeadPoisQuery(string RobotCode) : IQuery<RobotHeadPois>;
