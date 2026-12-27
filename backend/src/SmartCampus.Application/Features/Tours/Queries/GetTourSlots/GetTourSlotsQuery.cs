using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Queries.GetTourSlots;

/// <summary>Each configured shift of each day, judged for this revision and robot (docs/lich-tour-theo-ca.md §3).</summary>
public sealed record GetTourSlotsQuery(Guid RouteRevisionId, string RobotCode, DateOnly From, DateOnly To) : IQuery<TourSlotsView>;
