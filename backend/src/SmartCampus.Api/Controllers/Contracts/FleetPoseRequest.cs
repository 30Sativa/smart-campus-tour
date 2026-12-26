namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetPoseRequest(double X, double Y, double Yaw, DateTimeOffset CapturedAt);
