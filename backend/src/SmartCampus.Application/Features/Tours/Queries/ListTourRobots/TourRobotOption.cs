using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Queries.ListTourRobots;

/// <param name="NeedsInspection">
/// Read-only: the robot waits for an on-site check (ADR-0043 D13). Create still accepts it, because it may be released
/// before the Tour starts; only the Start preflight refuses it (robotNotNeedsInspection).
/// </param>
/// <param name="HeldByTourName">For a quick Tour only: another Tour holds the robot over the hold a quick Tour created now would take.</param>
/// <param name="HeldUntil">When that hold ends.</param>
/// <param name="Quick">For a quick Tour only: what a quick Tour created now would get; null when the route cannot size one.</param>
public sealed record TourRobotOption(string RobotCode, string? DisplayName, bool Usable, string? BlockReason,
    bool NeedsInspection = false, string? HeldByTourName = null, DateTimeOffset? HeldUntil = null, QuickTourPreview? Quick = null);
