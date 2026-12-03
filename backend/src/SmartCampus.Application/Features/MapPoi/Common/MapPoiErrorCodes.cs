namespace SmartCampus.Application.Features.MapPoi;

/// <summary>Validation failures carrying one of these codes are answered with 422 and their own message.</summary>
public static class MapPoiErrorCodes
{
    public const string CameraPresetInvalid = "POI_CAMERA_PRESET_INVALID";
    public const string PoseClearanceInsufficient = "POSE_CLEARANCE_INSUFFICIENT";
    /// <summary>ADR-0079: a POI created with the form carries its narration. Answered with 400 and its own message.</summary>
    public const string NarrationRequired = "POI_NARRATION_REQUIRED";
    public const string NarrationRequiredMessage = "Cần viết thuyết minh để tạo POI.";
}
