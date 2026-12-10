using System.Text.Json;
using Microsoft.Extensions.Configuration;
using SmartCampus.Infrastructure.Integrations.FleetSync;

namespace SmartCampus.Api.Cli;

internal sealed record FleetRobotProvisionArguments(
    bool Requested,
    string? RobotCode,
    string[] HostArguments,
    string? Error);
