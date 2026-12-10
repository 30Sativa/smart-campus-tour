using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RobotRenameResult(Guid Id, string RobotCode, string DisplayName, string RowVersion);
