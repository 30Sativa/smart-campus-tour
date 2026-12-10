using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourTalk.Commands.SendStaffTalkMessage;

public sealed class SendStaffTalkMessageCommandValidator : AbstractValidator<SendStaffTalkMessageCommand>
{
    public SendStaffTalkMessageCommandValidator()
    {
        RuleFor(c => c.TourId).NotEmpty();
        RuleFor(c => c.Actor).NotEmpty();
        RuleFor(c => c).Must(c => TourTalkLimits.NormalizeText(c.Text).Length > 0 || c.Audio is { Length: > 0 })
            .WithName("text").WithMessage("Tin nhắn cần có nội dung chữ hoặc đoạn ghi âm.");
        RuleFor(c => c.Text).Must(text => TourTalkLimits.NormalizeText(text).Length <= TourTalkLimits.MaxTextLength)
            .WithMessage($"Tin nhắn tối đa {TourTalkLimits.MaxTextLength} ký tự.");
        When(c => c.Audio is { Length: > 0 }, () =>
        {
            RuleFor(c => c.Audio!.Length).LessThanOrEqualTo(TourTalkLimits.MaxAudioBytes).WithName("audio")
                .WithMessage("Đoạn ghi âm quá lớn.");
            RuleFor(c => c.AudioContentType).Must(type => TourTalkLimits.NormalizeAudioType(type) is not null).WithName("audio")
                .WithMessage("Định dạng ghi âm không được hỗ trợ.");
            RuleFor(c => c.AudioDurationMs).NotNull().InclusiveBetween(1, TourTalkLimits.MaxAudioMilliseconds).WithName("durationMs")
                .WithMessage($"Đoạn ghi âm dài tối đa {TourTalkLimits.MaxAudioMilliseconds / 1000} giây.");
        });
    }
}
