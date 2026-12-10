using MediatR;

namespace SmartCampus.Application.Features.FleetHead.Commands.SetTourHeadMode;

public sealed record TourHeadModeResult(Guid TourId, string Mode);
