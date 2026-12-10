namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>One POI the robot may stop at, with the camera preset Staff set for it (route stop or POI revision).</summary>
public sealed record RobotHeadPoiView(Guid Id, string Name, decimal X, decimal Y, decimal Yaw, string CameraPreset);
