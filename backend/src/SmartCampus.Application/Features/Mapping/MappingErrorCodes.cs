namespace SmartCampus.Application.Features.Mapping;

/// <summary>Validation codes the robot recognises on the mapping endpoints (ADR-0092).</summary>
public static class MappingErrorCodes
{
    /// <summary>400: the preview frame is not a PNG within 512 px and 200 KB; the robot drops that frame.</summary>
    public const string PreviewInvalid = "PREVIEW_INVALID";
    /// <summary>422: the scanned package fails MapPackageValidator; the session fails with PACKAGE_INVALID.</summary>
    public const string PackageInvalid = "MAP_PACKAGE_INVALID";
}
