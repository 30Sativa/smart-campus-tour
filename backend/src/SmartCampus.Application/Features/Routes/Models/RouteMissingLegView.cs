using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

/// <summary>A leg no PASS run has driven yet. <c>FromStopId</c> null is the start, <c>ToStopId</c> null the end.</summary>
public sealed record RouteMissingLegView(Guid? FromStopId, string FromName, Guid? ToStopId, string ToName);
