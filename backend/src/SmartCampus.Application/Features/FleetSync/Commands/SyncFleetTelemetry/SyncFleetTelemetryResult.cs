using FluentValidation;
using Microsoft.Extensions.Logging;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;

public sealed record SyncFleetTelemetryResult(
    bool Duplicate,
    DateTimeOffset ReceivedAt,
    FleetTelemetrySnapshot Snapshot);
