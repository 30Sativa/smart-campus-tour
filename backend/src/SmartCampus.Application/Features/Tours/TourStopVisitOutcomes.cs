using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

public static class TourStopVisitOutcomes
{
    public const string Arrived = "ARRIVED";
    public const string Skipped = "SKIPPED";
}
