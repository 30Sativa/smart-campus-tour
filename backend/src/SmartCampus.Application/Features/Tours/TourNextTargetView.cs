using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>Where Next would go: <c>POI</c> with its stop, or <c>END</c> (the end pose, or completion at the last POI).</summary>
public sealed record TourNextTargetView(string Kind, Guid? StopId, string? Name);
