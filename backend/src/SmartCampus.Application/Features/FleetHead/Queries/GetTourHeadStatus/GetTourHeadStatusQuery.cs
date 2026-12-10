using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.FleetHead.Queries.GetTourHeadStatus;

public sealed record GetTourHeadStatusQuery(Guid TourId) : IQuery<TourHeadStatus>;
