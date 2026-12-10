using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>The rules a request's marks follow before the route is read.</summary>
public sealed class FallbackVideoMarksValidator : AbstractValidator<IReadOnlyList<FallbackVideoMark>>
{
    public FallbackVideoMarksValidator()
    {
        RuleFor(marks => marks.Count).LessThanOrEqualTo(TourFallbackVideoMarks.MaxMarks)
            .WithMessage($"Tối đa {TourFallbackVideoMarks.MaxMarks} mốc thời gian.");
        RuleFor(marks => marks).Must(marks => marks.Select(m => m.RevisionStopId).Distinct().Count() == marks.Count)
            .WithMessage("Mỗi điểm dừng chỉ có một mốc thời gian.");
        RuleForEach(marks => marks).ChildRules(mark =>
        {
            mark.RuleFor(m => m.RevisionStopId).NotEmpty();
            mark.RuleFor(m => m.StartSeconds).InclusiveBetween(0, TourFallbackVideoMarks.MaxSeconds)
                .WithMessage("Mốc thời gian phải nằm trong video.");
        });
    }
}
