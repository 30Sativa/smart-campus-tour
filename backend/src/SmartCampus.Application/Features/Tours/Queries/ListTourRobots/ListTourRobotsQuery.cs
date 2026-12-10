using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Queries.ListTourRobots;

/// <summary>
/// The Tour form's robot list, judged by the same rule as create and the slots API. <paramref name="Quick"/> also names the
/// Tour already holding each robot over a quick Tour's hold from now; create stays the final check.
/// </summary>
public sealed record ListTourRobotsQuery(Guid RouteRevisionId, bool Quick = false) : IQuery<IReadOnlyList<TourRobotOption>>;
