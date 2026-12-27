using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>A READY or REOPENED TourEvent with its actor's name, in event order.</summary>
public sealed record TourLifecycleStamp(string EventType, ActorStamp Actor);
