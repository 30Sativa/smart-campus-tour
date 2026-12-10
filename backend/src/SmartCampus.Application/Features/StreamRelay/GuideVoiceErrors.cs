using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk;

namespace SmartCampus.Application.Features.StreamRelay;

public static class GuideVoiceErrors
{
    public const string NotAvailable = "VOICE_NOT_AVAILABLE";

    public static ConflictException NotAvailable_() =>
        new("Kênh nói trực tiếp chưa được cấu hình trên máy chủ phát hình. Hãy nhắn bằng chữ.", NotAvailable);
}
