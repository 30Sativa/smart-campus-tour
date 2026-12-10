using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.MapPoi;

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
    public static IReadOnlyList<ConflictBlocker> Blockers(MapAreaReferenceCounts counts)
    {
        var blockers = new List<ConflictBlocker>();
        void Add(int count, string code, string label) { if (count > 0) blockers.Add(new(code, $"{label}: {count}")); }
        Add(counts.MapAssignments, "MAP_ASSIGNMENT", "Lần gán bản đồ cho robot (kể cả đã bỏ)");
        Add(counts.DeploymentChecks, "DEPLOYMENT_CHECK", "Lần kiểm tra triển khai");
        Add(counts.Pois, "POI", "POI");
        Add(counts.Routes, "ROUTE", "Tuyến");
        Add(counts.Tours, "TOUR", "Tour");
        Add(counts.RunningMappingSessions, "MAPPING_SESSION", "Phiên quét đang chạy");
        Add(counts.OtherAreaReferences, "OTHER_AREA", "Phiên bản ở khu vực khác dựa trên khu này");
        return blockers;
    }
}
