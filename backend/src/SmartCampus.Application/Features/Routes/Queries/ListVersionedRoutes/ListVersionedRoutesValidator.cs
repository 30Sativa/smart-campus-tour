using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed class ListVersionedRoutesValidator : AbstractValidator<ListVersionedRoutesQuery>
{
    public ListVersionedRoutesValidator()
    {
        RuleFor(query => query.Page).GreaterThan(0).LessThanOrEqualTo(1_000_000);
        RuleFor(query => query.Size).InclusiveBetween(1, 100);
        RuleFor(query => query.Search).MaximumLength(200);
        RuleFor(query => query.Sort).Must(sort => sort is "name" or "-name" or "createdAt" or "-createdAt");
    }
}
