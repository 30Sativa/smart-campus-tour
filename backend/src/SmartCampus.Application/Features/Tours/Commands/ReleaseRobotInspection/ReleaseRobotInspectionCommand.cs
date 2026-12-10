using SmartCampus.Application.Common.Models;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.ReleaseRobotInspection;

public sealed record ReleaseRobotInspectionCommand(Guid RobotId, Guid Actor, ReleaseRobotInspectionRequest Request)
    : ITourMutationCommand<ReleaseRobotInspectionResult>, SmartCampus.Application.Features.StaffNotifications.IStaffNoticeCommand;
