namespace SmartCampus.Application.Features.Mapping;

/// <summary>Validation codes the robot recognises on the mapping endpoints (ADR-0092).</summary>
public static class MappingErrorCodes
{
    /// <summary>400: the preview frame is not a PNG within 512 px and 200 KB; the robot drops that frame.</summary>
    public const string PreviewInvalid = "PREVIEW_INVALID";
    /// <summary>422: the scanned package fails MapPackageValidator; the session fails with PACKAGE_INVALID.</summary>
    public const string PackageInvalid = "MAP_PACKAGE_INVALID";
    /// <summary>
    /// 409: every version of the area is retired (ADR-0097), so a scan of it may not start and a package for it is refused
    /// (the session fails with end reason AREA_RETIRED). Restore the area first.
    /// </summary>
    public const string AreaRetired = "AREA_RETIRED";
    public const string AreaRetiredMessage = "Khu vực đã ngừng sử dụng. Khôi phục khu vực trong tab Ngừng sử dụng trước khi quét.";
}
