using System.Text.Json.Serialization;

namespace SmartCampus.Api.Controllers.Contracts;

/// <param name="StartTimeoutSec">StartNav only: seconds the robot waits for the Nav2 lifecycle (FleetCommands:NavStartTimeout).</param>
public sealed record FleetNavCommand(Guid CommandId, string Kind, DateTimeOffset IssuedAt,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? StartTimeoutSec = null);
