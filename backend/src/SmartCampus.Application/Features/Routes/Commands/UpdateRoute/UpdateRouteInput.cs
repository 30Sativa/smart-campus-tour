using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Commands.UpdateRoute;

public sealed record UpdateRouteInput(string ExpectedVersion, RouteInput Configuration);
