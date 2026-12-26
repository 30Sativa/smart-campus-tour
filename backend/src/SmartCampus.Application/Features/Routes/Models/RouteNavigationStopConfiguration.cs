using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteNavigationStopConfiguration(int StopOrder, byte[] PoiNavigationFingerprint,
    string CameraPreset, IReadOnlyList<RouteHeadStep> HeadSteps);
