using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>The Tour now runs <see cref="RouteRevisionId"/>; <see cref="UpdatedStops"/> name the stops whose text changed.</summary>
public sealed record TourNarrationRefreshResult(Guid Id, Guid RouteRevisionId, int RouteRevisionNumber,
    IReadOnlyList<string> UpdatedStops);
