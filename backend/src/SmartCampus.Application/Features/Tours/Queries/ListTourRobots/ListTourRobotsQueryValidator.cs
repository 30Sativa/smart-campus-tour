using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Queries.ListTourRobots;

public sealed class ListTourRobotsQueryValidator : AbstractValidator<ListTourRobotsQuery>
{
    public ListTourRobotsQueryValidator() => RuleFor(query => query.RouteRevisionId).NotEmpty();
}
