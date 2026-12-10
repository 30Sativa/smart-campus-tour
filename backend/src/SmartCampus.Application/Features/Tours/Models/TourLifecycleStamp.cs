using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>A READY or REOPENED TourEvent with its actor's name, in event order.</summary>
public sealed record TourLifecycleStamp(string EventType, ActorStamp Actor);
