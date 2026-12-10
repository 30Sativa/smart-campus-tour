using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Common.Abstractions.Simulation;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Api.Hubs;

public sealed record SimulationSnapshot(SimulationPose Pose, DateTimeOffset ReceivedAt);
