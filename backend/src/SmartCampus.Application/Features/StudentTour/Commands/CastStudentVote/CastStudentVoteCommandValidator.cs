using FluentValidation;

namespace SmartCampus.Application.Features.StudentTour.Commands.CastStudentVote;

public sealed class CastStudentVoteCommandValidator : AbstractValidator<CastStudentVoteCommand>
{
    public CastStudentVoteCommandValidator()
    {
        RuleFor(c => c.TourId).NotEmpty();
        RuleFor(c => c.StopVisitId).NotEmpty();
        RuleFor(c => c.StopId).NotEmpty();
    }
}
