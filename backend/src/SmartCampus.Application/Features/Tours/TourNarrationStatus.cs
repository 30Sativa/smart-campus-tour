using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// ADR-0067: whether a Tour still to run can take the newest approved narration of its POIs. <see cref="BlockedCode"/>
/// is null when it can; otherwise one of <see cref="TourNarrationRefresh"/>'s codes, with a sentence for Staff.
/// </summary>
public sealed record TourNarrationStatus(Guid TourId, Guid? RouteRevisionId, int? RouteRevisionNumber, bool CanRefresh,
    string? BlockedCode, string? BlockedReason, IReadOnlyList<TourNarrationStopView> Stops);
