namespace SmartCampus.Application.Features.MapPoi.MapModels;

/// <summary>One landmark pair: a point of the ROS <c>map</c> frame and the same point in the model (glTF x and z, metres).</summary>
public sealed record MapModelLandmark(double MapX, double MapY, double ModelX, double ModelZ);
