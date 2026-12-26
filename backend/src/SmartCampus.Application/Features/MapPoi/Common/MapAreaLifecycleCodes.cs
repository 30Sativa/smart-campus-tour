using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;

namespace SmartCampus.Application.Features.MapPoi.Common;

public static class MapAreaLifecycleCodes
{
    public const string InUse = "AREA_IN_USE";
    public const string HasData = "AREA_HAS_DATA";
    public const string RetiredAudit = "MAP_AREA_RETIRED";
    public const string RestoredAudit = "MAP_AREA_RESTORED";
    public const string DeletedAudit = "MAP_AREA_DELETED";
    /// <summary>The reason stamped on each version when the whole area is retired without one.</summary>
    public const string DefaultRetireReason = "Ngừng sử dụng cả khu vực";

    /// <summary>One line per kind of reference, in the order the dialog shows them; empty when the area is clean.</summary>
    public static IReadOnlyList<ConflictBlocker> Blockers(MapAreaReferenceCounts counts) =>
        Kinds(counts).Select(kind => new ConflictBlocker(kind.Code, $"{kind.Label}: {kind.Count}")).ToArray();

    /// <summary>The same kinds and counts for the area list's deleteBlockedBy, so the row names exactly what the delete refuses.</summary>
    public static IReadOnlyList<MapAreaDeleteBlocker> DeleteBlockedBy(MapAreaReferenceCounts counts) =>
        Kinds(counts).Select(kind => new MapAreaDeleteBlocker(kind.Code, kind.Count)).ToArray();

    private static IEnumerable<(string Code, string Label, int Count)> Kinds(MapAreaReferenceCounts counts) =>
        new (string Code, string Label, int Count)[]
        {
            ("MAP_ASSIGNMENT", "Lần gán bản đồ cho robot (kể cả đã bỏ)", counts.MapAssignments),
            ("DEPLOYMENT_CHECK", "Lần kiểm tra triển khai", counts.DeploymentChecks),
            ("POI", "POI", counts.Pois),
            ("ROUTE", "Tuyến", counts.Routes),
            ("TOUR", "Tour", counts.Tours),
            ("MAPPING_SESSION", "Phiên quét đang chạy", counts.RunningMappingSessions),
            ("OTHER_AREA", "Phiên bản ở khu vực khác dựa trên khu này", counts.OtherAreaReferences),
        }.Where(kind => kind.Count > 0);
}
