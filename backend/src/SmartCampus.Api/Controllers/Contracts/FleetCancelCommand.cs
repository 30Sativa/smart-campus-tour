using System.Text.Json.Serialization;

namespace SmartCampus.Api.Controllers;

public sealed record FleetCancelCommand(
    Guid CommandId,
    string Kind,
    Guid? LegId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Guid? TargetCommandId,
    DateTimeOffset IssuedAt);
