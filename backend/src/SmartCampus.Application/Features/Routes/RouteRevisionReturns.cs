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
