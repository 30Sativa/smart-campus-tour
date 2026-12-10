using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.RobotCredentials;

namespace SmartCampus.Api.Controllers;

public sealed record StaffRobotConnectionStatus(
    Guid Id, string RobotCode, string? DisplayName, string ConnectionStatus, DateTimeOffset? LastSyncReceivedAt);
