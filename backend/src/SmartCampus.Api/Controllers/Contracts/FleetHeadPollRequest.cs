namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetHeadPollRequest(Guid? Epoch, long AfterSeq, int WaitMs, FleetHeadStateRequest? Head);
