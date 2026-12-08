using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>Where a leg goes; <see cref="Stop"/> is null for the end pose.</summary>
internal sealed record TourLegTarget(RouteRevisionStop? Stop, decimal X, decimal Y, decimal Yaw)
{
    public static TourLegTarget To(RouteRevisionStop stop) => new(stop, stop.X, stop.Y, stop.Yaw);
    public static TourLegTarget End(RouteRevision revision) => new(null, revision.EndX!.Value, revision.EndY!.Value, revision.EndYaw!.Value);
}
