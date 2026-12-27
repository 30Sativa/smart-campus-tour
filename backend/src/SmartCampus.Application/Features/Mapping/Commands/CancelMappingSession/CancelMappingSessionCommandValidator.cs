using FluentValidation;

namespace SmartCampus.Application.Features.Mapping.Commands.CancelMappingSession;

public sealed class CancelMappingSessionCommandValidator : AbstractValidator<CancelMappingSessionCommand>
{
    public CancelMappingSessionCommandValidator() => RuleFor(c => c.Reason).MaximumLength(500);
}
