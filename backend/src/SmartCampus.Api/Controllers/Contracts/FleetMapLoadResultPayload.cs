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

/// <summary>ADR-0090 payload; NavUp is the first name of NavRunning, still read from robots that send only it.</summary>
public sealed record FleetMapLoadResultPayload(Guid? MapVersionId, string? PackageSha256, string? MapKey, string? FrameId, bool? NavUp = null,
    bool? NavRunning = null, bool? NavActive = null, string? LogTail = null);
