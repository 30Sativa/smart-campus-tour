using FluentValidation;
using Microsoft.Extensions.Logging;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;

// Transient telemetry mutates only the in-memory fleet projection. It deliberately
// does not implement ICommand, so UnitOfWorkBehavior never calls SQL SaveChanges.
public sealed record SyncFleetTelemetry(
    FleetRobotIdentity Robot,
    FleetTelemetryReport Report,
    byte[] VerifiedCredentialHash,
    bool IsConnectionConfirmedForCredential = false) : IRequest<SyncFleetTelemetryResult>;
