using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>One candidate of the ballot at the current POI; <see cref="PoiId"/> is the id the Student stop list uses.</summary>
public sealed record TourBallotCandidate(Guid StopId, Guid PoiId, string Name, int Votes);
