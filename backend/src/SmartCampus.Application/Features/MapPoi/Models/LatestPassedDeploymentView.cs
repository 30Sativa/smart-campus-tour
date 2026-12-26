namespace SmartCampus.Application.Features.MapPoi.Models;

// No `= default` on a struct parameter of a response record: the OpenAPI document generator answers 500 for it.
public sealed record LatestPassedDeploymentView(string RobotCode, DateTimeOffset RecordedAt, string PackageSha256, Guid RobotId);
