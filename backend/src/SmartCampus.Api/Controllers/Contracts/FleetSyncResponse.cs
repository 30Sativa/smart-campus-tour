namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetSyncResponse(
    bool Accepted,
    bool Duplicate,
    DateTimeOffset ReceivedAt,
    IReadOnlyList<object> Commands);
