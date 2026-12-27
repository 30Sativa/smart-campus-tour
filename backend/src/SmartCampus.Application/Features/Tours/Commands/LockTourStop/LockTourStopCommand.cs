using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.LockTourStop;

/// <summary>The Operator locks (<paramref name="Locked"/> true) or unlocks a POI of a running voting Tour (ADR-0065 rule 8).</summary>
public sealed record LockTourStopCommand(Guid Id, Guid StopId, Guid Actor, bool Locked, string Reason) : ITourMutationCommand<TourMutationResult>;
