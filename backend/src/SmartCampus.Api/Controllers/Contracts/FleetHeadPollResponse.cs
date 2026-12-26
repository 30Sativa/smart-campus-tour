namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetHeadPollResponse(Guid Epoch, FleetHeadWireCommand[] Commands);
