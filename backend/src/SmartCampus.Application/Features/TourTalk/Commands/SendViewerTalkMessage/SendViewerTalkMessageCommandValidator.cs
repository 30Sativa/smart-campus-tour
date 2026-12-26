using FluentValidation;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Commands.SendViewerTalkMessage;

public sealed class SendViewerTalkMessageCommandValidator : AbstractValidator<SendViewerTalkMessageCommand>
{
    public SendViewerTalkMessageCommandValidator()
    {
        RuleFor(c => c.TourId).NotEmpty();
        RuleFor(c => c.Text).Must(text => TourTalkLimits.NormalizeText(text).Length is >= 1 and <= TourTalkLimits.MaxTextLength)
            .WithMessage($"Tin nhắn phải có từ 1 đến {TourTalkLimits.MaxTextLength} ký tự.");
    }
}
