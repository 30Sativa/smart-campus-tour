using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.StudentTour.Queries.GetStudentRobotPosition;

/// <summary>Null data while the Tour is not RUNNING, has no robot, or the robot has reported no pose.</summary>
public sealed record GetStudentRobotPositionQuery(Guid TourId, string? SessionToken) : IQuery<StudentRobotPosition?>;
