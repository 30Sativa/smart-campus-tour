using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Features.Invitations;
using SmartCampus.Application.Features.PersonalDataRetention;
using SmartCampus.Application.Features.PersonalDataRetention.Commands.ErasePersonalData;
using SmartCampus.Application.Features.PersonalDataRetention.Queries.ListToursDueForPersonalDataErasure;
using SmartCampus.Application.Features.TourEngagement.Queries.GetTourEngagement;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0077 (FR-40d / NS-07): viewer personal data is erased Tours:PersonalDataRetentionDays (30) after the Tour.</summary>
public sealed class PersonalDataRetentionSqlTests
{
    [SchemaV11Fact]
    public async Task ATourEnded31DaysAgo_IsErased_KeepingRowsStatesAndTheEngagementCounts()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        var seed = await Seed(h, endedDaysAgo: 31);
        var reportBefore = await Report(h);
        // The report has something to keep: one accepted individual row, joined through its session.
        var individual = Assert.Single((await h.Send(new GetTourEngagementQuery(h.TourId))).Audience, a => a.RowType == "INDIVIDUAL");
        Assert.Equal((1, 1), (individual.AcceptedRows, individual.JoinedRows));

        Assert.Equal([h.TourId], await h.Send(new ListToursDueForPersonalDataErasureQuery()));
        Assert.Equal(2, await h.Send(new ErasePersonalDataCommand(h.TourId)));

        await using var db = h.Context();
        var rows = await db.RosterRows.AsNoTracking().OrderBy(r => r.RowNumber).ToArrayAsync();
        Assert.Equal(2, rows.Length);
        Assert.All(rows, row =>
        {
            Assert.Equal(PersonalDataErasure.ErasedName, row.DisplayName);
            Assert.Equal(PersonalDataErasure.ErasedEmail, row.Email);
            Assert.Null(row.ClassName);
            Assert.Null(row.ReviewReason);
        });
        // Ids, types and states stay: the report and the history still count them.
        Assert.Equal([(seed.Individual, "INDIVIDUAL", "ACCEPTED", true), (seed.Rejected, "INDIVIDUAL", "REJECTED", true)],
            rows.Select(r => (r.Id, r.RowType, r.ParticipationState, r.IsActive)));
        var change = await db.RosterEmailChangeRequests.AsNoTracking().SingleAsync();
        Assert.Equal((PersonalDataErasure.ErasedCurrentEmail, PersonalDataErasure.ErasedProposedEmail, (string?)null, "ACCEPTED"),
            (change.CurrentEmail, change.ProposedEmail, change.ReviewReason, change.State));
        Assert.Null((await db.GroupRegistrations.AsNoTracking().SingleAsync()).RejectionReason);
        // The Representative's account is not a viewer row.
        Assert.Equal("Người đại diện", (await db.GroupRegistrations.AsNoTracking().SingleAsync()).ContactName);

        // The access code can no longer be used: revoked, its session closed, nothing left to resend.
        var invitation = await db.Invitations.AsNoTracking().Include(i => i.RosterRow).ThenInclude(r => r.Registration)
            .ThenInclude(r => r.Tour).SingleAsync();
        Assert.NotNull(invitation.RevokedAt);
        Assert.Empty(invitation.AccessCodeProtected);
        Assert.False(InvitationPolicy.CanEnter(invitation.RosterRow.Registration.Tour, invitation.RosterRow.Registration, invitation, DateTimeOffset.UtcNow));
        var session = await db.BrowserSessions.AsNoTracking().SingleAsync();
        Assert.Equal("INVITATION_REVOKED", session.EndReason);

        // One audit row with counts only, nothing a person can be found by.
        var audit = await db.AuditLogs.AsNoTracking().SingleAsync(a => a.Action == PersonalDataErasure.AuditAction);
        Assert.Equal((h.TourId, (Guid?)null, "Tour", "SYSTEM"), (audit.TourId!.Value, audit.ActorUserId, audit.EntityType, audit.ResultCode));
        using var data = JsonDocument.Parse(audit.DataJson!);
        Assert.Equal(["retentionDays", "registrations", "rows", "emailChanges", "invitations", "sessionsClosed"],
            data.RootElement.EnumerateObject().Select(p => p.Name));
        Assert.Equal((30, 1, 2, 1, 1, 1), (data.RootElement.GetProperty("retentionDays").GetInt32(),
            data.RootElement.GetProperty("registrations").GetInt32(), data.RootElement.GetProperty("rows").GetInt32(),
            data.RootElement.GetProperty("emailChanges").GetInt32(), data.RootElement.GetProperty("invitations").GetInt32(),
            data.RootElement.GetProperty("sessionsClosed").GetInt32()));
        foreach (var secret in new[] { "Nguyễn Văn A", "student.a@example.test", "10A1", "Trùng" })
            Assert.DoesNotContain(secret, audit.DataJson);

        // WF-E reads the same numbers after the erasure.
        Assert.Equal(reportBefore, await Report(h));
    }

    [SchemaV11Fact]
    public async Task ATourWithUnclosedEarlyDepartureSession_KeepsExactViewersLeftAfterRetention()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        await Seed(h, endedDaysAgo: 31);
        // Move LastSeenAt to mid-tour (20 min before EndedAt) with EndedAt = NULL (viewer closed browser tab mid-tour).
        await h.Database.ExecuteAsync($"""
            UPDATE s SET s.LastSeenAt = DATEADD(MINUTE, -20, t.EndedAt), s.EndedAt = NULL, s.EndReason = NULL
            FROM dbo.BrowserSessions s
            JOIN dbo.Invitations i ON i.Id = s.InvitationId
            JOIN dbo.RosterRows r ON r.Id = i.RosterRowId
            JOIN dbo.GroupRegistrations g ON g.Id = r.RegistrationId
            JOIN dbo.Tours t ON t.Id = g.TourId
            WHERE t.Id = '{h.TourId}';
            """);

        var before = await h.Send(new GetTourEngagementQuery(h.TourId));
        Assert.Equal(1, before.ViewersLeftDuringTour);

        Assert.Equal(2, await h.Send(new ErasePersonalDataCommand(h.TourId)));

        var after = await h.Send(new GetTourEngagementQuery(h.TourId));
        Assert.Equal(1, after.ViewersLeftDuringTour);
        Assert.Equal(JsonSerializer.Serialize(before), JsonSerializer.Serialize(after));
    }

    [SchemaV11Fact]
    public async Task ATourEnded29DaysAgo_IsNotTouched()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        await Seed(h, endedDaysAgo: 29);

        Assert.Empty(await h.Send(new ListToursDueForPersonalDataErasureQuery()));
        Assert.Equal(0, await h.Send(new ErasePersonalDataCommand(h.TourId)));

        await using var db = h.Context();
        Assert.Equal(["Nguyễn Văn A", "Trần Thị B"], await db.RosterRows.AsNoTracking().OrderBy(r => r.RowNumber).Select(r => r.DisplayName).ToArrayAsync());
        Assert.Equal("student.a.new@example.test", (await db.RosterEmailChangeRequests.AsNoTracking().SingleAsync()).ProposedEmail);
        Assert.Null((await db.Invitations.AsNoTracking().SingleAsync()).RevokedAt);
        Assert.False(await db.AuditLogs.AnyAsync(a => a.Action == PersonalDataErasure.AuditAction));
    }

    [SchemaV11Fact]
    public async Task ASecondRun_ChangesNothing_AndWritesNoSecondAudit()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        await Seed(h, endedDaysAgo: 31);
        Assert.Equal(2, await h.Send(new ErasePersonalDataCommand(h.TourId)));
        var first = await Snapshot(h);

        Assert.Empty(await h.Send(new ListToursDueForPersonalDataErasureQuery()));
        Assert.Equal(0, await h.Send(new ErasePersonalDataCommand(h.TourId)));

        Assert.Equal(first, await Snapshot(h));
        await using var db = h.Context();
        Assert.Single(await db.AuditLogs.AsNoTracking().Where(a => a.Action == PersonalDataErasure.AuditAction).ToArrayAsync());
    }

    [SchemaV11Fact]
    public async Task AScheduledTour_IsNeverErased()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        await Seed(h, endedDaysAgo: 31);
        await h.Database.ExecuteAsync($"UPDATE dbo.Tours SET State = 'SCHEDULED', StartedAt = NULL, EndedAt = NULL, ScheduledStartAt = DATEADD(DAY, -40, SYSDATETIMEOFFSET()) WHERE Id = '{h.TourId}';");

        Assert.Empty(await h.Send(new ListToursDueForPersonalDataErasureQuery()));
        Assert.Equal(0, await h.Send(new ErasePersonalDataCommand(h.TourId)));
    }

    [Fact]
    public void TheRetentionPeriod_IsConfigurable_AndAnUnusableOneFailsAtStartup()
    {
        Assert.Equal(30, new PersonalDataRetentionSettings(null).RetentionDays);
        Assert.Equal(7, new PersonalDataRetentionSettings(7).RetentionDays);
        Assert.Throws<InvalidOperationException>(() => new PersonalDataRetentionSettings(0));
        Assert.Throws<InvalidOperationException>(() => new PersonalDataRetentionSettings(3651));
    }

    private sealed record Seeded(Guid Individual, Guid Rejected);

    /// <summary>
    /// One registration of the harness Tour: an accepted individual row with an invitation, an open session and an accepted
    /// email change, and a rejected row with a reason; then the Tour is marked COMPLETED <paramref name="endedDaysAgo"/> days ago.
    /// </summary>
    private static async Task<Seeded> Seed(TourReadySqlTests.Harness h, int endedDaysAgo)
    {
        var registration = Guid.NewGuid();
        var individual = Guid.NewGuid();
        var rejected = Guid.NewGuid();
        var invitation = Guid.NewGuid();
        await h.Database.ExecuteAsync($"""
            INSERT dbo.GroupRegistrations (Id, TourId, RepresentativeUserId, SchoolName, GroupName, ContactName, ContactEmail, State, SubmittedAt, CreatedAt, RejectionReason)
            VALUES ('{registration}', '{h.TourId}', '{h.StaffId}', N'THPT Lưu trữ', N'Nhóm 1', N'Người đại diện', N'rep@example.test', 'APPROVED', SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET(), N'Trùng với Nguyễn Văn A');
            INSERT dbo.RosterRows (Id, RegistrationId, RowNumber, RowType, DisplayName, Email, ClassName, ParticipationState, IsActive, CreatedAt)
            VALUES ('{individual}', '{registration}', 1, 'INDIVIDUAL', N'Nguyễn Văn A', N'student.a@example.test', N'10A1', 'ACCEPTED', 1, SYSDATETIMEOFFSET());
            INSERT dbo.RosterRows (Id, RegistrationId, RowNumber, RowType, DisplayName, Email, ClassName, ParticipationState, ReviewReason, IsActive, CreatedAt)
            VALUES ('{rejected}', '{registration}', 2, 'INDIVIDUAL', N'Trần Thị B', N'student.b@example.test', N'10A2', 'REJECTED', N'Trùng với Nguyễn Văn A', 1, SYSDATETIMEOFFSET());
            INSERT dbo.RosterEmailChangeRequests (Id, RosterRowId, RequestId, CurrentEmail, ProposedEmail, RequestedByUserId, State, CreatedAt, ReviewedAt, ReviewedByUserId, ReviewReason)
            VALUES (NEWID(), '{individual}', NEWID(), N'student.a.old@example.test', N'student.a.new@example.test', '{h.StaffId}', 'ACCEPTED', SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET(), '{h.StaffId}', N'Học sinh Nguyễn Văn A đổi email');
            INSERT dbo.Invitations (Id, RosterRowId, AccessCodeHash, AccessCodeProtected, AccessVersion, CodeIssuedAt, ExpiresAt, CreatedAt)
            VALUES ('{invitation}', '{individual}', HASHBYTES('SHA2_256', N'{invitation}'), 0x0102030405, 1, SYSDATETIMEOFFSET(), DATEADD(DAY, 1, SYSDATETIMEOFFSET()), SYSDATETIMEOFFSET());
            INSERT dbo.BrowserSessions (Id, InvitationId, SessionTokenHash, CreatedAt, LastSeenAt, ExpiresAt)
            VALUES (NEWID(), '{invitation}', HASHBYTES('SHA2_256', N'session-{invitation}'), DATEADD(DAY, -{endedDaysAgo}, SYSDATETIMEOFFSET()), DATEADD(DAY, -{endedDaysAgo}, SYSDATETIMEOFFSET()), DATEADD(DAY, 1, SYSDATETIMEOFFSET()));
            UPDATE dbo.TourRobotReservations SET ReleasedAt = SYSDATETIMEOFFSET(), ReleasedByUserId = '{h.StaffId}' WHERE TourId = '{h.TourId}';
            UPDATE dbo.Tours SET State = 'COMPLETED', StartedAt = DATEADD(MINUTE, -30, DATEADD(DAY, -{endedDaysAgo}, SYSDATETIMEOFFSET())),
                EndedAt = DATEADD(DAY, -{endedDaysAgo}, SYSDATETIMEOFFSET()) WHERE Id = '{h.TourId}';
            """);
        return new(individual, rejected);
    }

    private static async Task<string> Report(TourReadySqlTests.Harness h) =>
        JsonSerializer.Serialize(await h.Send(new GetTourEngagementQuery(h.TourId)));

    private static async Task<string> Snapshot(TourReadySqlTests.Harness h)
    {
        await using var db = h.Context();
        return JsonSerializer.Serialize(new
        {
            rows = await db.RosterRows.AsNoTracking().OrderBy(r => r.RowNumber).Select(r => new { r.DisplayName, r.Email, r.ClassName, r.ReviewReason, r.UpdatedAt }).ToArrayAsync(),
            changes = await db.RosterEmailChangeRequests.AsNoTracking().Select(c => new { c.CurrentEmail, c.ProposedEmail, c.ReviewReason }).ToArrayAsync(),
            invitations = await db.Invitations.AsNoTracking().Select(i => new { i.RevokedAt, i.AccessCodeProtected, i.UpdatedAt }).ToArrayAsync(),
            sessions = await db.BrowserSessions.AsNoTracking().Select(s => new { s.EndedAt, s.EndReason }).ToArrayAsync(),
        });
    }
}
