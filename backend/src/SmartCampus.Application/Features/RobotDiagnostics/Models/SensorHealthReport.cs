namespace SmartCampus.Application.Features.RobotDiagnostics;

public sealed record SensorHealthReport(
    SensorStatus Lidar,
    ImuSensorStatus Imu,
    SensorStatus Odometry,
    SensorStatus DepthCamera);
