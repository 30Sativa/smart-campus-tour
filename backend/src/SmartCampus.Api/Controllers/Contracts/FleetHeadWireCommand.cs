using System.Text.Json.Serialization;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.FleetHead;
using SmartCampus.Application.Features.FleetHead.Commands.PollHeadCommands;
using SmartCampus.Application.Features.FleetHead.Queries.GetRobotHeadPois;

namespace SmartCampus.Api.Controllers;

/// <summary>Only the fields of the command's kind appear on the wire.</summary>
public sealed record FleetHeadWireCommand(
    long Seq,
    string Kind,
    DateTimeOffset IssuedAt,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? PanSteps,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TiltSteps,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? PanDir,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TiltDir,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? PanDeg,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? TiltDeg,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TtlMs,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? SweepDeg);
