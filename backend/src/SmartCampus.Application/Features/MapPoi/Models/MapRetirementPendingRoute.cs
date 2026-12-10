using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record MapRetirementPendingRoute(Guid RouteId, Guid RevisionId, string Name, int RevisionNumber);
