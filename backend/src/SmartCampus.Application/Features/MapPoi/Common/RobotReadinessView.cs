using System.Globalization;
using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// What a robot list row and a map's running robot show (ADR-0066). <see cref="NextStep"/> is the setup step to do next,
/// for display only: it never changes <see cref="State"/>.
/// </summary>
public sealed record RobotReadinessView(
    string State, string? ReasonCode, string? Reason, Guid? MapVersionId, string? MapLabel,
    DateTimeOffset? DeploymentCheckedAt, bool ReportingOnAssignedMap, string? NextStep = null, string? Detail = null);
