namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetHeadStateRequest(string State, bool Referenced, double? PanDeg, double? TiltDeg, DateTimeOffset? ObservedAt);
