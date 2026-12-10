using SmartCampus.Application.Common.Abstractions.FleetCamera;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.StreamRelay;

public static class StreamAccessErrors
{
    public const string NotAvailable = "STREAM_NOT_AVAILABLE";

    public static ConflictException NotAvailable_() =>
        new("Hình trực tiếp chưa mở cho phiên này: Tour chưa tới lúc xem, đã kết thúc hoặc không dùng robot có camera.",
            NotAvailable);

    public const string FallbackNotAvailable = "FALLBACK_NOT_AVAILABLE";

    public static ConflictException FallbackNotAvailable_() =>
        new("Video dự phòng chỉ xem được khi Tour đang diễn ra và đã có video dự phòng.", FallbackNotAvailable);
}
