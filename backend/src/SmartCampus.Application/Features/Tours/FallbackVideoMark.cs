using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>ADR-0075 stage 2: the second of the fallback video at which the recording reaches one POI of the Tour's route.</summary>
public sealed record FallbackVideoMark(Guid RevisionStopId, int StartSeconds);
