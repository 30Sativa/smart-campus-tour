using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Api.Controllers.Contracts;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Domain.Entities;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// docs/contracts/fleet-commands/v1: what the poll serializes for each kind equals the shared fixture the robot bridge's
/// parse_poll_response is tested against (robot/ros2_ws/src/fleet_bridge/test). No database: the same wire builder and the
/// API's JSON options (MVC defaults: the API configures none). A bridge that cannot read one of these is out of date.
/// </summary>
public sealed class FleetCommandsWireContractTests
{
    private static readonly Guid SessionId = Guid.Parse("5d2e6f80-91a2-4b3c-8d4e-f5a6b7c8d902");

    [Fact]
    public void StartMapping_IsTheSharedFixture()
    {
        var command = Command("3c1f5a7e-2b9d-4e6f-8a01-b2c3d4e5f601", RobotCommandKinds.StartMapping, "2026-12-09T02:00:00Z");
        AssertPollEquals("poll-response-startmapping.json", command, new MappingCommandWire(SessionId, "tang-6", false));
    }

    [Fact]
    public void StopMapping_IsTheSharedFixture()
    {
        var command = Command("4e2a6b8f-3cae-4f70-9b12-c3d4e5f6a702", RobotCommandKinds.StopMapping, "2026-12-09T02:20:00Z");
        AssertPollEquals("poll-response-stopmapping.json", command, new MappingCommandWire(SessionId, "tang-6", false));
    }

    [Fact]
    public void LoadMap_IsTheSharedFixture()
    {
        var command = Command("6a4c8d01-5e2f-4a93-8b34-e5f6a7b8c903", RobotCommandKinds.LoadMap, "2026-12-09T01:00:00Z");
        command.MapVersionId = Guid.Parse("7b5d9e12-6f3a-4ba4-9c45-f6a7b8c9d004");
        command.MapKey = "tang-6-v2";
        command.FrameId = "map";
        command.PackageSha256 = Convert.FromHexString("9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08");
        AssertPollEquals("poll-response-loadmap.json", command, null);
    }

    [Fact]
    public void StartNav_IsTheSharedFixture()
    {
        var command = Command("8c6eaf23-7a4b-4cb5-8d56-a7b8c9d0e105", RobotCommandKinds.StartNav, "2026-12-09T01:05:00Z");
        AssertPollEquals("poll-response-startnav.json", command, null);
    }

    [Fact]
    public void SetInitialPose_IsTheSharedFixture()
    {
        var command = Command("90000000-0000-4000-8000-000000000001", RobotCommandKinds.SetInitialPose, "2026-12-13T08:00:00Z");
        command.Purpose = RobotCommandPurposes.Nav;
        command.MapKey = "room-a-v1";
        command.FrameId = "map";
        (command.X, command.Y, command.Yaw) = (1.25m, -0.5m, 1.570796m);
        AssertPollEquals("poll-response-setinitialpose.json", command, null);
    }

    [Fact]
    public void GoTo_IsTheSharedFixture()
    {
        var command = Command("0d6c2f4a-8f0e-4b8c-9a51-2c7e4f1a3b01", RobotCommandKinds.GoTo, "2026-11-10T02:00:00Z");
        command.LegId = Guid.Parse("7a3e9c12-4b6d-4f1e-8c2a-9d0b1e2f3a41");
        command.MapKey = "tang-6-v1";
        command.FrameId = "map";
        (command.X, command.Y, command.Yaw) = (12.5m, -3.25m, 1.5708m);
        command.RouteRevisionStopId = Guid.Parse("c1f2e3d4-5a6b-4c7d-8e9f-0a1b2c3d4e51");
        command.AcceptBy = DateTimeOffset.Parse("2026-11-10T02:00:10Z", CultureInfo.InvariantCulture);
        AssertPollEquals("poll-response-goto.json", command, null);
    }

    [Fact]
    public void Mapping_commands_carry_no_legId_at_all()
    {
        // The field an older bridge read as a UUID for every kind it did not know: absent, not null, on these kinds.
        foreach (var name in new[] { "poll-response-startmapping.json", "poll-response-stopmapping.json", "poll-response-loadmap.json", "poll-response-startnav.json", "poll-response-setinitialpose.json" })
            Assert.False(Fixture(name)["data"]!["command"]!.AsObject().ContainsKey("legId"), name);
    }

    [Fact]
    public void A_bad_command_result_fixture_is_a_valid_terminal_failure()
    {
        var result = Fixture("result-terminal-bad-command.json");
        Assert.Equal(("TERMINAL", "FAILED", "BAD_COMMAND"), (result["phase"]!.GetValue<string>(), result["outcome"]!.GetValue<string>(),
            result["reason"]!.GetValue<string>()));
        Assert.Null(result["legId"]);
        Assert.Equal(Fixture("poll-response-startmapping.json")["data"]!["command"]!["commandId"]!.GetValue<string>(),
            result["commandId"]!.GetValue<string>());
    }

    private static RobotCommand Command(string id, string kind, string issuedAt) => new()
    {
        Id = Guid.Parse(id), Kind = kind, Purpose = RobotCommandPurposes.Mapping, State = RobotCommandStates.Pending, IsOpen = true,
        IssuedAt = DateTimeOffset.Parse(issuedAt, CultureInfo.InvariantCulture), RowVersion = [1]
    };

    private static void AssertPollEquals(string fixture, RobotCommand command, MappingCommandWire? mapping)
    {
        var options = new Microsoft.AspNetCore.Mvc.JsonOptions().JsonSerializerOptions;
        var actual = JsonNode.Parse(JsonSerializer.Serialize(
            BaseResponse.Ok(new FleetCommandPollResponse(FleetCommandWire.For(command, mapping, new FleetCommandSettings())), "Current command."), options))!;
        AssertJsonEqual(Fixture(fixture), actual, "$");
    }

    /// <summary>The same JSON, key for key; timestamps compare as instants ("…00.000+00:00" equals "…00+00:00").</summary>
    private static void AssertJsonEqual(JsonNode? expected, JsonNode? actual, string path)
    {
        switch (expected)
        {
            case null:
                Assert.True(actual is null, $"{path}: expected null, got {actual?.ToJsonString()}");
                return;
            case JsonObject expectedObject:
                var actualObject = Assert.IsType<JsonObject>(actual);
                Assert.Equal(expectedObject.Select(p => p.Key).Order(StringComparer.Ordinal), actualObject.Select(p => p.Key).Order(StringComparer.Ordinal));
                foreach (var (key, value) in expectedObject) AssertJsonEqual(value, actualObject[key], $"{path}.{key}");
                return;
            case JsonValue expectedValue when expectedValue.GetValueKind() == JsonValueKind.String && actual is JsonValue actualValue &&
                actualValue.GetValueKind() == JsonValueKind.String &&
                DateTimeOffset.TryParse(expectedValue.GetValue<string>(), CultureInfo.InvariantCulture, DateTimeStyles.None, out var expectedAt) &&
                expectedValue.GetValue<string>().Contains('T'):
                Assert.True(DateTimeOffset.TryParse(actualValue.GetValue<string>(), CultureInfo.InvariantCulture, DateTimeStyles.None, out var actualAt),
                    $"{path}: {actualValue} is not a timestamp");
                Assert.Equal(expectedAt, actualAt);
                return;
            default:
                Assert.True(JsonNode.DeepEquals(expected, actual), $"{path}: expected {expected.ToJsonString()}, got {actual?.ToJsonString()}");
                return;
        }
    }

    private static JsonNode Fixture(string name) => JsonNode.Parse(File.ReadAllText(
        Path.Combine(AppContext.BaseDirectory, "ContractFixtures", "fleet-commands", "v1", name)))!;
}
