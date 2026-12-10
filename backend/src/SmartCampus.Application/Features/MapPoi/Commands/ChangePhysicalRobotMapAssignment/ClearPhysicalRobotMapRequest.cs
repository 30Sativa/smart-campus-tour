using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ClearPhysicalRobotMapRequest(Guid RequestId, string ExpectedRowVersion);
