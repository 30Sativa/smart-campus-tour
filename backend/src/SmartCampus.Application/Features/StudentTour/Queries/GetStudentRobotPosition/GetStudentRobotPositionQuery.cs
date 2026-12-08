using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetHead;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>Null data while the Tour is not RUNNING, has no robot, or the robot has reported no pose.</summary>
public sealed record GetStudentRobotPositionQuery(Guid TourId, string? SessionToken) : IQuery<StudentRobotPosition?>;
