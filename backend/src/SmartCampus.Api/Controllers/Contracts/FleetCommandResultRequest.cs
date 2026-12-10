using FluentValidation;
using FluentValidation.Results;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.Tours.Commands.PollRobotCommand;
using SmartCampus.Application.Features.Tours.Commands.ReportCommandResult;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Api.Controllers;

public sealed record FleetArrivedPoseRequest(double X, double Y, double YawDeg, string? FrameId = null, Guid? MapVersionId = null);

public sealed record FleetCommandResultRequest(Guid CommandId, Guid? LegId, Guid StreamId, DateTimeOffset ReportedAt, string Phase, string? Outcome, string? Reason,
    FleetMapLoadResultPayload? Payload = null, FleetArrivedPoseRequest? ArrivedPose = null);
