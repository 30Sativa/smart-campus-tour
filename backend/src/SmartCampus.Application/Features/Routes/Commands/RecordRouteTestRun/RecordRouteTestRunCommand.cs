using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.TechnicalEvidence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record RecordRouteTestRunCommand(Guid ActorUserId, Guid RouteId, Guid RevisionId, RouteRunRequest Request)
    : IRouteMutationCommand<RouteRevisionView>, SmartCampus.Application.Features.StaffNotifications.IStaffNoticeCommand, IRouteQueueCommand;
