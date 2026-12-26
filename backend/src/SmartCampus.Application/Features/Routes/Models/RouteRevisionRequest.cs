namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteRevisionRequest(Guid RequestId, int ExpectedCurrentRevision);
