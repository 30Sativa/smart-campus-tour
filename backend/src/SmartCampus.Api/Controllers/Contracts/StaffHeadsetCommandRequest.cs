namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>Body of <c>POST /api/staff/manage/robots/{robotCode}/headset/commands</c>: <c>WAKE</c> or <c>SLEEP</c>.</summary>
public sealed record StaffHeadsetCommandRequest(string? Action);
