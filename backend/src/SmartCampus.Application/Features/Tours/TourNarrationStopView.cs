using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>One stop of a Tour and the narration it would say: the Tour's snapshot and the POI's newest approved text.</summary>
public sealed record TourNarrationStopView(Guid StopId, int StopOrder, string Name, string? CurrentText,
    string? ApprovedText, int? ApprovedRevisionNumber, bool HasNewer);
