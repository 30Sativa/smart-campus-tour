namespace SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

/// <summary>ADR-0095, update 2026-12-10: the codes of the on-site confirmation.</summary>
public static class PoiCheckRunCodes
{
    /// <summary>403: only the Technical Staff member who pressed "Chạy tới điểm" confirms the run.</summary>
    public const string StarterOnly = "STARTER_ONLY";

    /// <summary>400: a PASS needs one on-site photo uploaded through the ADR-0078 evidence-photo upload.</summary>
    public const string PhotoRequired = "PHOTO_REQUIRED";

    /// <summary>The run's FailureCode when the starter answers "Không đạt" on site (replaces CAMERA_REJECTED for new rows).</summary>
    public const string OnSiteRejected = "ON_SITE_REJECTED";
}
