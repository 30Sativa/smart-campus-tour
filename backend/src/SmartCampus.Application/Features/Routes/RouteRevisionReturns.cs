using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// ADR-0102: Technical Staff return a submitted route revision that is still waiting for its test run to Staff with a reason,
/// the way a POI reads "Không đạt · chờ Staff". The revision then reads <see cref="Returned"/>: no test run, no Tour. Staff
/// saves a new revision and submits it; the returned one stays as history. A revision that passed is never returned.
/// </summary>
public static class RouteRevisionReturns
{
    /// <summary>The VerificationStatus of a returned revision, in place of its test result.</summary>
    public const string Returned = "RETURNED";
    public const string ReturnedCode = "ROUTE_RETURNED";
    public const string RunOpenCode = "ROUTE_TEST_RUN_OPEN";
    public const string NotCurrentCode = "STALE_ROUTE_REVISION";
    public const int MinReasonLength = 10;
    public const int MaxReasonLength = 1000;
    public const string ReturnedAudit = "ROUTE_REVISION_RETURNED";

    public const string ReturnedMessage =
        "Phiên bản tuyến đã bị Kỹ thuật trả lại cho Staff nên không chạy thử và không tạo Tour được. Staff sửa tuyến rồi gửi phiên bản mới.";
}

/// <summary>
/// ADR-0102: a route with no Tour (any state, CANCELLED and COMPLETED included) on any of its revisions is deleted for good;
/// otherwise it can only be retired (ROUTE_HAS_TOURS, naming up to <see cref="NamedTours"/> Tours and how many more).
/// </summary>
public static class RouteDeletion
{
    public const string HasToursCode = "ROUTE_HAS_TOURS";
    public const string DeletedAudit = "ROUTE_DELETED";
    public const int NamedTours = 3;

    /// <summary>The Tour names shown, and how many more Tours there are.</summary>
    public static (IReadOnlyList<string> Named, int More) Blockers(IReadOnlyList<string> tourNames) =>
        (tourNames.Take(NamedTours).ToArray(), Math.Max(0, tourNames.Count - NamedTours));

    public static ConflictException HasTours(IReadOnlyList<string> tourNames)
    {
        var (named, more) = Blockers(tourNames);
        var list = string.Join(", ", named) + (more > 0 ? $" và {more} Tour khác" : "");
        return new ConflictException($"Đã dùng trong Tour {list}, chỉ ngừng sử dụng được.", HasToursCode,
            blockers: named.Select(name => new ConflictBlocker("TOUR", name))
                .Concat(more > 0 ? new[] { new ConflictBlocker("MORE_TOURS", $"và {more} Tour khác") } : Array.Empty<ConflictBlocker>()).ToArray());
    }
}
