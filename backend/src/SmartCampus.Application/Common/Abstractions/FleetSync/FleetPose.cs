namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record FleetPose(double X, double Y, double Yaw, DateTimeOffset CapturedAt);
