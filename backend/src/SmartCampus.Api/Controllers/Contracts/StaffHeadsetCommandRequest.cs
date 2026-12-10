using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.FleetCamera;
using SmartCampus.Application.Features.FleetCamera.Commands.LeaseCamera;
using SmartCampus.Application.Features.FleetCamera.Commands.SendHeadsetCommand;
using SmartCampus.Application.Features.FleetCamera.Queries.GetRobotHeadset;

namespace SmartCampus.Api.Controllers;

/// <summary>Body of <c>POST /api/staff/manage/robots/{robotCode}/headset/commands</c>: <c>WAKE</c> or <c>SLEEP</c>.</summary>
public sealed record StaffHeadsetCommandRequest(string? Action);
