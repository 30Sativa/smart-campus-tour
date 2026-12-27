namespace SmartCampus.Application.Features.MapPoi.MapModels;

public sealed record MapModelFitResult(double Theta, double Scale, double X0, double Y0, double? MedianResidualMeters,
    double? MaxResidualMeters);
