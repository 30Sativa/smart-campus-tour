using FluentValidation;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.VideoMode;

namespace SmartCampus.Application.Features.Tours.Preparation;

public sealed class TourInputValidator : AbstractValidator<TourInput>
{
    public TourInputValidator()
    {
        RuleFor(t => t.Name).NotEmpty().Must(v => !string.IsNullOrWhiteSpace(v)).MaximumLength(150);
        RuleFor(t => t.Description).MaximumLength(1000);
        RuleFor(t => t.RouteId).NotEmpty();
        RuleFor(t => t.ScheduledStartAt).NotEmpty()
            .Must(t => t.UtcTicks % TimeSpan.TicksPerMillisecond == 0).WithMessage("Lịch Tour hỗ trợ độ chính xác tới millisecond.");
        RuleFor(t => t.FallbackVideoUrl).MaximumLength(1000).Must(url => string.IsNullOrWhiteSpace(url) ||
            Uri.TryCreate(url.Trim(), UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" && string.IsNullOrEmpty(uri.UserInfo));
        RuleFor(t => t.FallbackVideoMarks!).SetValidator(new FallbackVideoMarksValidator()).When(t => t.FallbackVideoMarks is not null);
        RuleFor(t => t.FallbackVideoMarks).Must(marks => marks is null || marks.Count == 0).When(t => string.IsNullOrWhiteSpace(t.FallbackVideoUrl))
            .WithMessage("Cần tải video dự phòng lên trước khi chọn mốc thời gian.");
    }
}
