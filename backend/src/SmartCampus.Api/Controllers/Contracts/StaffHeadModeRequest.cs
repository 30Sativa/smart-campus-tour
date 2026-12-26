namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>Body of PUT /api/staff/manage/tours/{id}/head-mode: <c>AUTO</c> or <c>MANUAL</c>.</summary>
public sealed record StaffHeadModeRequest(string Mode);
