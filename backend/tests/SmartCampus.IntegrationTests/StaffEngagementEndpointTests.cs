using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0071: the engagement report is Staff-only, validates its period and reports an empty one as zeros.</summary>
public sealed class StaffEngagementEndpointTests
{
    private const string Overview = "/api/staff/engagement?from=2026-11-01T00:00:00%2B07:00&to=2026-12-01T00:00:00%2B07:00";

    [SchemaV11Fact]
    public async Task StaffReadsTheReport_OtherRolesCannot_AndTheRangeIsValidated()
    {
        await using var database = await InitialAdminSeederTests.EmptySchemaDatabase.CreateAsync();
        await database.InsertUserAsync(true, username: "engagement.staff", roles: ["STAFF"]);
        await database.InsertUserAsync(true, username: "engagement.technical", roles: ["TECHNICAL_STAFF"]);
        await database.InsertUserAsync(true, username: "engagement.admin", roles: ["ADMIN"]);
        await database.InsertUserAsync(true, username: "engagement.rep", roles: ["SCHOOL_REPRESENTATIVE"]);
        await using var host = await PoiManagementEndpointTests.ApiHost.StartForDatabaseAsync(database.ConnectionString);

        using (var anonymous = await host.Client.GetAsync(Overview)) Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        foreach (var other in new[] { "engagement.technical", "engagement.admin", "engagement.rep" })
        {
            var token = await RepresentativeEndpointTests.LoginAsync(host.Client, other);
            using var forbidden = await Send(host.Client, token, Overview);
            Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        }

        var staff = await RepresentativeEndpointTests.LoginAsync(host.Client, "engagement.staff");
        using (var response = await Send(host.Client, staff, Overview))
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var data = json.RootElement.GetProperty("data");
            Assert.Equal(0, data.GetProperty("tourCount").GetInt32());
            Assert.Equal(JsonValueKind.Null, data.GetProperty("joinRate").ValueKind);
            Assert.Empty(data.GetProperty("pois").EnumerateArray());
            Assert.False(data.GetProperty("truncated").GetBoolean());
        }
        using (var reversed = await Send(host.Client, staff,
            "/api/staff/engagement?from=2026-12-01T00:00:00Z&to=2026-11-01T00:00:00Z"))
            Assert.Equal(HttpStatusCode.BadRequest, reversed.StatusCode);
        using (var unknown = await Send(host.Client, staff, $"/api/staff/manage/tours/{Guid.NewGuid():D}/engagement"))
            Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }

    [SchemaV11Fact]
    public async Task EndToEndSqlQueries_ReturnAccurateOverviewFiltersTimelineAndCancelledCounts()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        var now = DateTimeOffset.UtcNow;
        var started = now.AddHours(-2);
        var ended = started.AddMinutes(20);
        var visit1 = Guid.NewGuid();
        var regId = Guid.NewGuid();
        var rowA = Guid.NewGuid();
        var rowB = Guid.NewGuid();
        var invA = Guid.NewGuid();
        var invB = Guid.NewGuid();
        var cancelledTourId = Guid.NewGuid();

        await h.Database.ExecuteAsync($$"""
            UPDATE dbo.TourRobotReservations SET ReleasedAt = SYSDATETIMEOFFSET(), ReleasedByUserId = '{{h.StaffId}}' WHERE TourId = '{{h.TourId}}';
            UPDATE dbo.Tours SET State = 'COMPLETED', StartedAt = '{{started:O}}', EndedAt = '{{ended:O}}' WHERE Id = '{{h.TourId}}';

            INSERT dbo.GroupRegistrations (Id, TourId, RepresentativeUserId, SchoolName, GroupName, ContactName, ContactEmail, State, SubmittedAt, CreatedAt)
            VALUES ('{{regId}}', '{{h.TourId}}', '{{h.StaffId}}', N'THPT E2E', N'Nhóm E2E', N'Cô Lan', N'lan@example.test', 'APPROVED', SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET());
            INSERT dbo.RosterRows (Id, RegistrationId, RowNumber, RowType, DisplayName, Email, ClassName, ParticipationState, IsActive, CreatedAt)
            VALUES ('{{rowA}}', '{{regId}}', 1, 'INDIVIDUAL', N'Học sinh A', N'a@example.test', N'12A1', 'ACCEPTED', 1, SYSDATETIMEOFFSET()),
                   ('{{rowB}}', '{{regId}}', 2, 'SHARED_VIEWING', N'Phòng chiếu 1', N'room1@example.test', N'12A2', 'ACCEPTED', 1, SYSDATETIMEOFFSET());
            INSERT dbo.Invitations (Id, RosterRowId, AccessCodeHash, AccessCodeProtected, AccessVersion, CodeIssuedAt, ExpiresAt, CreatedAt)
            VALUES ('{{invA}}', '{{rowA}}', HASHBYTES('SHA2_256', N'{{invA}}'), 0x01, 1, SYSDATETIMEOFFSET(), DATEADD(DAY, 1, SYSDATETIMEOFFSET()), SYSDATETIMEOFFSET()),
                   ('{{invB}}', '{{rowB}}', HASHBYTES('SHA2_256', N'{{invB}}'), 0x02, 1, SYSDATETIMEOFFSET(), DATEADD(DAY, 1, SYSDATETIMEOFFSET()), SYSDATETIMEOFFSET());
            INSERT dbo.BrowserSessions (Id, InvitationId, SessionTokenHash, CreatedAt, LastSeenAt, EndedAt, EndReason, ExpiresAt)
            VALUES (NEWID(), '{{invA}}', HASHBYTES('SHA2_256', N's-a'), '{{started.AddMinutes(-5):O}}', '{{started.AddMinutes(5):O}}', '{{started.AddMinutes(5):O}}', 'LOGOUT', DATEADD(DAY, 1, SYSDATETIMEOFFSET())),
                   (NEWID(), '{{invB}}', HASHBYTES('SHA2_256', N's-b'), '{{started.AddMinutes(-5):O}}', '{{ended:O}}', NULL, NULL, DATEADD(DAY, 1, SYSDATETIMEOFFSET()));

            DECLARE @revId uniqueidentifier = (SELECT RouteRevisionId FROM dbo.Tours WHERE Id = '{{h.TourId}}');
            DECLARE @stop1 uniqueidentifier = (SELECT TOP 1 Id FROM dbo.RouteRevisionStops WHERE RouteRevisionId = @revId ORDER BY StopOrder);
            DECLARE @routeId uniqueidentifier = (SELECT RouteId FROM dbo.RouteRevisions WHERE Id = @revId);

            INSERT dbo.TourEvents (TourId, EventType, OccurredAt, StopVisitId, TargetStopOrder, DataJson)
            VALUES ('{{h.TourId}}', 'TOUR_STARTED', '{{started:O}}', NULL, NULL, NULL),
                   ('{{h.TourId}}', 'STOP_ARRIVED', '{{started.AddMinutes(2):O}}', '{{visit1}}', 1, CONCAT('{"stopId":"', CONVERT(varchar(36), @stop1), '"}')),
                   ('{{h.TourId}}', 'STUDENT_QUESTION_ASKED', '{{started.AddMinutes(4):O}}', '{{visit1}}', NULL, '{"phase":"TOUR","rowType":"INDIVIDUAL","outOfScope":false}'),
                   ('{{h.TourId}}', 'STUDENT_QUESTION_ASKED', '{{started.AddMinutes(5):O}}', '{{visit1}}', NULL, '{"phase":"TOUR","rowType":"SHARED_VIEWING","outOfScope":true}'),
                   ('{{h.TourId}}', 'VISIT_CLOSED', '{{started.AddMinutes(8):O}}', '{{visit1}}', NULL, NULL),
                   ('{{h.TourId}}', 'TOUR_COMPLETED', '{{ended:O}}', NULL, NULL, NULL);

            -- Add a second Tour cancelled BEFORE start in the same period window
            INSERT dbo.Tours (Id, Name, RouteId, ActiveRouteId, RouteRevisionId, OperatorUserId, ScheduledStartAt, State, IsHeld, IsShortNotice, EndReason, CreatedByUserId, CreatedAt, Capacity)
            VALUES ('{{cancelledTourId}}', N'Tour hủy trước giờ', @routeId, @routeId, @revId, '{{h.StaffId}}', '{{started.AddMinutes(30):O}}', 'CANCELLED', 0, 0, N'Đổi lịch trường', '{{h.StaffId}}', SYSDATETIMEOFFSET(), 20);
            """);

        await using var host = await PoiManagementEndpointTests.ApiHost.StartForDatabaseAsync(h.Database.ConnectionString);
        var token = await RepresentativeEndpointTests.LoginAsync(host.Client, "ready.staff");

        var from = Uri.EscapeDataString(now.AddDays(-1).ToString("O"));
        var to = Uri.EscapeDataString(now.AddDays(1).ToString("O"));

        // 1) Individual Tour report (COMPLETED)
        using (var tourResp = await Send(host.Client, token, $"/api/staff/manage/tours/{h.TourId:D}/engagement"))
        {
            Assert.Equal(HttpStatusCode.OK, tourResp.StatusCode);
            using var json = JsonDocument.Parse(await tourResp.Content.ReadAsStringAsync());
            var data = json.RootElement.GetProperty("data");
            Assert.Equal("COMPLETED", data.GetProperty("outcomeKind").GetString());
            Assert.Equal(1200, data.GetProperty("actualDurationSeconds").GetInt32());
            Assert.Equal(1, data.GetProperty("viewersLeftDuringTour").GetInt32());
            Assert.Equal(2, data.GetProperty("questions").GetProperty("total").GetInt32());
            Assert.Equal(1, data.GetProperty("questions").GetProperty("outOfScope").GetInt32());
            Assert.Equal(new[] { "TOUR_STARTED", "STOP_ARRIVED", "TOUR_COMPLETED" },
                data.GetProperty("timeline").EnumerateArray().Select(e => e.GetProperty("type").GetString()!).ToArray());
            // Verify zero PII in entire payload (BR-42)
            var raw = json.RootElement.GetRawText();
            foreach (var pii in new[] { "Học sinh A", "a@example.test", "12A1", "Phòng chiếu 1", "room1@example.test", "Cô Lan" })
                Assert.DoesNotContain(pii, raw);
        }

        // 2) Individual Tour report (CANCELLED_BEFORE_START)
        using (var cancelledResp = await Send(host.Client, token, $"/api/staff/manage/tours/{cancelledTourId:D}/engagement"))
        {
            Assert.Equal(HttpStatusCode.OK, cancelledResp.StatusCode);
            using var json = JsonDocument.Parse(await cancelledResp.Content.ReadAsStringAsync());
            var data = json.RootElement.GetProperty("data");
            Assert.Equal("CANCELLED_BEFORE_START", data.GetProperty("outcomeKind").GetString());
            Assert.Equal("Đổi lịch trường", data.GetProperty("endReason").GetString());
            Assert.Empty(data.GetProperty("timeline").EnumerateArray());
        }

        // 3) Period overview (unfiltered): 1 completed + 1 cancelled before start -> completionRate = 0.5
        string routeIdText;
        using (var overviewResp = await Send(host.Client, token, $"/api/staff/engagement?from={from}&to={to}"))
        {
            Assert.Equal(HttpStatusCode.OK, overviewResp.StatusCode);
            using var json = JsonDocument.Parse(await overviewResp.Content.ReadAsStringAsync());
            var data = json.RootElement.GetProperty("data");
            Assert.Equal(1, data.GetProperty("tourCount").GetInt32());
            Assert.Equal(1, data.GetProperty("completedTourCount").GetInt32());
            Assert.Equal(1, data.GetProperty("cancelledBeforeStartTourCount").GetInt32());
            Assert.Equal(2, data.GetProperty("totalScheduledTourCount").GetInt32());
            Assert.Equal(0.5, data.GetProperty("completionRate").GetDouble());
            Assert.Single(data.GetProperty("trends").EnumerateArray());
            var routes = data.GetProperty("routes").EnumerateArray().ToArray();
            Assert.Single(routes);
            routeIdText = routes[0].GetProperty("routeId").GetString()!;
        }

        // 4) Period overview filtered by routeId + outcome=COMPLETED -> completionRate must be null (not tautological 100%)
        using (var filteredResp = await Send(host.Client, token, $"/api/staff/engagement?from={from}&to={to}&routeId={routeIdText}&outcome=COMPLETED"))
        {
            Assert.Equal(HttpStatusCode.OK, filteredResp.StatusCode);
            using var json = JsonDocument.Parse(await filteredResp.Content.ReadAsStringAsync());
            var data = json.RootElement.GetProperty("data");
            Assert.Equal(1, data.GetProperty("tourCount").GetInt32());
            Assert.Equal(0, data.GetProperty("cancelledBeforeStartTourCount").GetInt32());
            Assert.Equal(JsonValueKind.Null, data.GetProperty("completionRate").ValueKind);
        }

        // 5) Period overview filtered by outcome=ENDED_EARLY -> 0 tours
        using (var earlyResp = await Send(host.Client, token, $"/api/staff/engagement?from={from}&to={to}&outcome=ENDED_EARLY"))
        {
            Assert.Equal(HttpStatusCode.OK, earlyResp.StatusCode);
            using var json = JsonDocument.Parse(await earlyResp.Content.ReadAsStringAsync());
            var data = json.RootElement.GetProperty("data");
            Assert.Equal(0, data.GetProperty("tourCount").GetInt32());
        }

        // 6) Invalid outcome filter returns 400
        using (var badOutcome = await Send(host.Client, token, $"/api/staff/engagement?from={from}&to={to}&outcome=UNKNOWN"))
            Assert.Equal(HttpStatusCode.BadRequest, badOutcome.StatusCode);
    }

    private static Task<HttpResponseMessage> Send(HttpClient client, string token, string path)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client.SendAsync(request);
    }
}
