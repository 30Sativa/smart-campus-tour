using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteAvailabilityRequest(Guid RequestId, string ExpectedRowVersion);
