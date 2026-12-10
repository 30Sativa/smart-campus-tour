namespace SmartCampus.Application.Features.FleetHead;

public sealed record HeadPollBatch(Guid Epoch, IReadOnlyList<HeadCommand> Commands);
