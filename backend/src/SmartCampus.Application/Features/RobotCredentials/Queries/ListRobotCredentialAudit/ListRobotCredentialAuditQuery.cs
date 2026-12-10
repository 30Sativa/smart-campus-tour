using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.RobotCredentials;

public sealed record ListRobotCredentialAuditQuery(
    string? Action, string? RobotCode, Guid? ActorUserId,
    DateTimeOffset? From, DateTimeOffset? To, int Page)
    : IQuery<PagedResult<RobotCredentialAuditEntry>>;
