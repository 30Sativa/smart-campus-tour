using System.Text.Json.Serialization;

namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>Only the fields of the command's kind appear on the wire.</summary>
public sealed record FleetHeadWireCommand(
    long Seq,
    string Kind,
    DateTimeOffset IssuedAt,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? PanSteps,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TiltSteps,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? PanDir,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TiltDir,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? PanDeg,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? TiltDeg,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TtlMs,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? SweepDeg);
