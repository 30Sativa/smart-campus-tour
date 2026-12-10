using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.AuditLogs;

public sealed record AuditLogEntry(long Id, DateTimeOffset OccurredAt, string Action, string EntityType, string EntityId,
    Guid? ActorUserId, string? ActorName, Guid? TourId, string? TourName, string? RobotCode, string? ResultCode,
    string? RouteName = null, DateTimeOffset? RouteRevisionSavedAt = null);
