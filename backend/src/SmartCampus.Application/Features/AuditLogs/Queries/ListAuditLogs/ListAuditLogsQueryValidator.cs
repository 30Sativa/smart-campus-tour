using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.AuditLogs;

public sealed class ListAuditLogsQueryValidator : AbstractValidator<ListAuditLogsQuery>
{
    public ListAuditLogsQueryValidator()
    {
        RuleFor(query => query.Filter.Action).MaximumLength(64);
        RuleFor(query => query.Filter.Actor).MaximumLength(100);
        RuleFor(query => query.Filter.Page).InclusiveBetween(1, 100_000);
        RuleFor(query => query.Filter.Size).InclusiveBetween(1, 100);
        RuleFor(query => query.Filter).Must(filter => !filter.From.HasValue || !filter.To.HasValue || filter.From <= filter.To)
            .WithMessage("From must be less than or equal to To.");
    }
}
