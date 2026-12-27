namespace SmartCampus.Application.Features.RobotDiagnostics.Models;

public sealed record SensorHealthReport(
    SensorStatus Lidar,
    ImuSensorStatus Imu,
    SensorStatus Odometry,
    SensorStatus DepthCamera);
