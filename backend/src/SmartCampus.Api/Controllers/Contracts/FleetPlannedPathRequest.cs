namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetPlannedPathRequest(DateTimeOffset CapturedAt, IReadOnlyList<FleetPathPointRequest>? Points);
