namespace SmartCampus.Application.Common.Abstractions.Mapping;

/// <summary>map → base TF at the frame: metres and yaw in radians (counter-clockwise from the map x axis).</summary>
public sealed record MappingRobotPose(double X, double Y, double Yaw);
