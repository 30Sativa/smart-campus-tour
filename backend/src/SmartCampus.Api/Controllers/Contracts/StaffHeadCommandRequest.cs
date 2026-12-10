using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.FleetHead;
using SmartCampus.Application.Features.FleetHead.Commands.SendHeadCommand;
using SmartCampus.Application.Features.FleetHead.Commands.SetTourHeadMode;
using SmartCampus.Application.Features.FleetHead.Queries.GetTourHeadStatus;

namespace SmartCampus.Api.Controllers;

/// <summary>Body of POST /api/staff/manage/tours/{id}/head-commands; only the fields of <see cref="Kind"/> may be set.</summary>
public sealed record StaffHeadCommandRequest(
    string Kind, int? PanSteps, int? TiltSteps, int? PanDir, int? TiltDir,
    double? PanDeg, double? TiltDeg, int? SweepDeg = null);
