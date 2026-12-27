using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.RobotCredentials.Queries.GetRobotCredential;

public sealed record GetRobotCredentialQuery(string RobotCode) : IRequest<RobotCredentialView>;
