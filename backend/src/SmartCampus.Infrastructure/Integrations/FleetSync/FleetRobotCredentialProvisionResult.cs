using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Infrastructure.Authentication;
using SmartCampus.Infrastructure.Persistence;
using SmartCampus.Infrastructure.Persistence.Repositories;

namespace SmartCampus.Infrastructure.Integrations.FleetSync;

public sealed record FleetRobotCredentialProvisionResult(string RobotCode, string Credential);
