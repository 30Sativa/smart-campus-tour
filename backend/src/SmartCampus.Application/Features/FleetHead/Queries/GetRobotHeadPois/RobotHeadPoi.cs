using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.FleetHead.Queries.GetRobotHeadPois;

/// <summary><see cref="CameraPreset"/> is canonical (<c>PoiCameraPresets</c>); an older unknown value is sent as NONE.</summary>
public sealed record RobotHeadPoi(Guid Id, string Name, double X, double Y, double Yaw, string CameraPreset);
