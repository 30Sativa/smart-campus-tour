using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// ADR-0075 stage 2 (update 2026-12-04): the POI the Operator chose for the fallback video, stored as a
/// <see cref="TourLifecycleEvents.FallbackVideoPoiSelected"/> event; the relay plays from that POI's mark.
/// </summary>
public sealed record FallbackVideoPoiData(Guid RevisionStopId);
