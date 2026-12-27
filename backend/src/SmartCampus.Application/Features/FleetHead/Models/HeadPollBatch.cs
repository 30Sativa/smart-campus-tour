namespace SmartCampus.Application.Features.FleetHead.Models;

public sealed record HeadPollBatch(Guid Epoch, IReadOnlyList<HeadCommand> Commands);
