using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record CurrentlyDeployedRobot(string RobotCode, DateTimeOffset CheckedAt);
