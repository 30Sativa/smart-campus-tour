using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

public sealed record TourEndedEarlyView(Guid ActorUserId, string ActorName, Guid? OperatorUserId, string? OperatorName,
    DateTimeOffset? OperatorLastSeenAt);
