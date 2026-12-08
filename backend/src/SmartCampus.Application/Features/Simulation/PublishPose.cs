using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Simulation;

namespace SmartCampus.Application.Features.Simulation;

// Transient telemetry deliberately uses IRequest, not a transactional ICommand:
// it must never resolve a database context or commit high-frequency poses to SQL.
public sealed record PublishPose(SimulationPose Pose) : IRequest;
