using SmartCampus.Application.Features.MapPoi.Common;

namespace SmartCampus.Application.Features.MapPoi.PoiImport;

internal sealed record PoiImportPlan(IReadOnlyList<PoiImportPlannedFile> Files, RobotMapReadinessResult RobotReadiness);
