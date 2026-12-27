namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>Body of POST /api/staff/manage/tours/{id}/head-commands; only the fields of <see cref="Kind"/> may be set.</summary>
public sealed record StaffHeadCommandRequest(
    string Kind, int? PanSteps, int? TiltSteps, int? PanDir, int? TiltDir,
    double? PanDeg, double? TiltDeg, int? SweepDeg = null);
