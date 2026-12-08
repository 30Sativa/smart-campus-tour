using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public static class MapRetirementCodes
{
    public const string Stale = "MAP_VERSION_STALE";
    public const string RobotAssigned = "MAP_VERSION_ROBOT_ASSIGNED";
    public const string PendingReviews = "MAP_VERSION_HAS_PENDING_REVIEWS";
    public const string UpcomingTours = "MAP_VERSION_HAS_UPCOMING_TOURS";
    public const string RetiredAudit = "MAP_VERSION_RETIRED";
    public const string ReopenedAudit = "MAP_VERSION_REOPENED";
}
