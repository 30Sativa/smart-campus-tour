using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Narration;

namespace SmartCampus.Application.Features.Tours.Commands.RefreshTourNarration;

/// <summary>
/// ADR-0067. A route command, not a Tour one: it may save and submit a route revision, which needs the route
/// transaction (serializable). It still lives under Tours.Commands, so the Tour pages are told after commit.
/// </summary>
public sealed record RefreshTourNarrationCommand(Guid Id, Guid Actor, RefreshTourNarrationRequest Request)
    : IRouteMutationCommand<TourNarrationRefreshResult>;
