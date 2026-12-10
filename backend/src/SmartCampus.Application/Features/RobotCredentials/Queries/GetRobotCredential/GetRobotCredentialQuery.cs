using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.RobotCredentials;

public sealed record GetRobotCredentialQuery(string RobotCode) : IRequest<RobotCredentialView>;
