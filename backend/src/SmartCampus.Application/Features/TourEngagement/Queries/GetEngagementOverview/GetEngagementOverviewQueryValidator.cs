using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourEngagement.Queries;

public sealed class GetEngagementOverviewQueryValidator : AbstractValidator<GetEngagementOverviewQuery>
{
    public static readonly TimeSpan MaxRange = TimeSpan.FromDays(366);
    private static readonly string[] AllowedOutcomes = [EngagementTourOutcomes.Completed, EngagementTourOutcomes.EndedEarly];

    public GetEngagementOverviewQueryValidator()
    {
        RuleFor(query => query.To).Must((query, to) => query.From < to)
            .WithMessage("Ngày bắt đầu phải trước ngày kết thúc.");
        RuleFor(query => query.To).Must((query, to) => to - query.From <= MaxRange)
            .WithMessage("Khoảng thời gian tối đa là 366 ngày.");
        RuleFor(query => query.Outcome)
            .Must(outcome => string.IsNullOrWhiteSpace(outcome) || AllowedOutcomes.Contains(outcome.Trim().ToUpperInvariant()))
            .WithMessage("Bộ lọc kết quả Tour chỉ chấp nhận COMPLETED hoặc ENDED_EARLY.");
    }
}
