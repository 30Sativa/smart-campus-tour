using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Tours.Commands.ContinueTourAfterRestart;

public sealed record ContinueTourAfterRestartRequest(Guid RequestId, string ExpectedRowVersion);
public sealed record ContinueTourAfterRestartCommand(Guid Id, Guid Actor, ContinueTourAfterRestartRequest Request) : ITourMutationCommand<TourMutationResult>;

public sealed class ContinueTourAfterRestartCommandValidator : AbstractValidator<ContinueTourAfterRestartCommand>
{
    public ContinueTourAfterRestartCommandValidator()
    {
        RuleFor(c => c.Id).NotEmpty();
        RuleFor(c => c.Actor).NotEmpty();
        RuleFor(c => c.Request).NotNull();
        When(c => c.Request is not null, () =>
        {
            RuleFor(c => c.Request.RequestId).NotEmpty();
            RuleFor(c => c.Request.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        });
    }
}
