using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Tours;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>
/// <see cref="StopId"/>, <see cref="Progress"/> (VISITED, SKIPPED, CURRENT, NEXT, REMAINING) and <see cref="LockReason"/> are
/// set only on a route where Viewers choose the next stop (ADR-0065); <see cref="StopId"/> is what a vote names.
/// <see cref="Position"/> (ADR-0088) is the stop's pose in the map frame of <see cref="StudentTourView.MapKey"/>; null when
/// unknown.
/// </summary>
public sealed record StudentTourStop(int Order, Guid PoiId, string Name, string? Description, string? NarrationText,
    string? AudioUrl, int? NarrationSeconds, int DwellSeconds, Guid? StopId = null, string? Progress = null, string? LockReason = null,
    StudentTourPosition? Position = null);

/// <summary>
/// Progress of a RUNNING Tour, copied from its progress columns. <c>Step</c> is the Tour's CurrentStep and is null
/// until the first dispatch writes it. <c>VideoMode</c> (ADR-0075) is LIVE or FALLBACK, as the Operator set it;
/// <c>VideoModeSince</c> is the time of that switch, null while the Tour never switched. <c>NarrationStartsAt</c> is the
/// server time at which the current stop's narration starts, the same moment the headset MC starts its subtitles;
/// null when unknown, and the page then starts reading as soon as it sees the arrival.
/// </summary>
public sealed record StudentTourProgress(string? Step, Guid? CurrentPoiId, Guid? LastArrivedPoiId, bool NeedsAssistance,
    bool IsHeld, string VideoMode = TourVideoModes.Live, DateTimeOffset? VideoModeSince = null,
    DateTimeOffset? NarrationStartsAt = null);

/// <summary>
/// <see cref="Ballot"/> is null when the route does not vote or no POI is current (ADR-0065). An open ballot is
/// <c>Paused</c> while the Tour plays the fallback video (ADR-0075). <see cref="ServerTime"/> is the server clock when it
/// answered, so the page can place <c>NarrationStartsAt</c> on its own clock. <see cref="MapKey"/> (ADR-0088) is the map of
/// the route revision the Tour runs, null when unknown.
/// </summary>
public sealed record StudentTourView(IReadOnlyList<StudentTourStop> Stops, StudentTourProgress? Progress, TourBallotView? Ballot = null,
    DateTimeOffset? ServerTime = null, string? MapKey = null);

/// <summary>Route and progress for the invited Student page (docs/architecture.md §3.2.3). Read-only.</summary>
public sealed record GetStudentTourViewQuery(Guid TourId, string? SessionToken) : IQuery<StudentTourView>;

public sealed class GetStudentTourViewQueryHandler(IStudentAccessRepository access, IStudentTourViewReader reader,
    IInvitationCodeService codes, InvitationSettings settings, TimeProvider clock, ITourVoteRepository votes,
    INarrationSpeech speech, NarrationTimingSettings? timing = null)
    : IRequestHandler<GetStudentTourViewQuery, StudentTourView>
{
    private readonly NarrationTimingSettings timing = timing ?? new NarrationTimingSettings();

    private static UnauthorizedException Invalid() =>
        new("Mã truy cập hoặc phiên không hợp lệ, đã hết hạn hoặc bị thu hồi.");

    public async Task<StudentTourView> Handle(GetStudentTourViewQuery query, CancellationToken ct)
    {
        if (!settings.Enabled || string.IsNullOrEmpty(query.SessionToken)) throw Invalid();
        var tokenHash = codes.Hash("browser-session:" + query.SessionToken);
        // Same session rules as Q&A (open, unexpired, unrevoked, active ACCEPTED row), in any Tour state.
        var now = clock.GetUtcNow();
        _ = await access.FindQuestionAccessAsync(query.TourId, tokenHash, now, ct) ?? throw Invalid();
        var data = await reader.LoadAsync(query.TourId, ct) ?? throw Invalid();
        var stops = data.Stops
            .Select(s => new StudentTourStop(s.Order, s.PoiId, s.Name, s.Description, s.NarrationText,
                SafeAudioUrl(s.AudioUrl) ?? SpokenNarrationUrl(s, speech.Enabled), s.NarrationSeconds, s.DwellSeconds,
                Position: s.Position))
            .ToList();
        var progress = data.State == "RUNNING"
            ? new StudentTourProgress(data.CurrentStep, data.CurrentPoiId, data.LastArrivedPoiId,
                data.OperationalStatus == "NEEDS_ASSISTANCE", data.IsHeld, TourVideoModes.Of(data.VideoEvent), data.VideoEventAt,
                NarrationTiming.StartsAt(data.CurrentStep, data.ArrivedAt, timing))
            : null;
        if (await votes.FindVotingRouteAsync(query.TourId, ct) is not { } route) return new StudentTourView(stops, progress, null, now, data.MapKey);

        var state = await TourVoting.LoadAsync(votes, route.Tour, route.Revision, route.Stops, ct);
        var locks = TourVoting.Locks(state).ToDictionary(item => item.StopId, item => item.Reason);
        var byOrder = route.Stops.ToDictionary(stop => stop.StopOrder);
        stops = stops.Select(stop => byOrder.TryGetValue(stop.Order, out var revisionStop)
            ? stop with { StopId = revisionStop.Id, Progress = TourVoting.Progress(state, revisionStop.Id, now),
                LockReason = locks.GetValueOrDefault(revisionStop.Id) }
            : stop).ToList();
        var row = await votes.FindVoterRowAsync(query.TourId, tokenHash, now, ct);
        var ballot = TourVoting.Ballot(state, now, row);
        if (ballot is { Open: true } && progress?.VideoMode == TourVideoModes.Fallback) ballot = ballot with { Paused = true };
        return new StudentTourView(stops, progress, ballot, now, data.MapKey);
    }

    /// <summary>
    /// The browser plays POI audio directly, so only an https URL without credentials or a same-site path is passed
    /// on; anything else becomes null.
    /// </summary>
    /// <summary>
    /// ADR-0081: a versioned stop is read by the server voice when one is configured; the path is on the API, not the
    /// web site. Without it the page reads the text with the browser voice.
    /// </summary>
    public static string? SpokenNarrationUrl(StudentTourStopData stop, bool speechEnabled) =>
        speechEnabled && stop.NarrationRevisionId is { } id && !string.IsNullOrWhiteSpace(stop.NarrationText)
            ? NarrationAudio.PathFor(id) : null;

    public static string? SafeAudioUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;
        url = url.Trim();
        if (url.StartsWith('/'))
            return url.StartsWith("//", StringComparison.Ordinal) || url.Contains('\\') ? null : url;
        return Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps
            && string.IsNullOrEmpty(uri.UserInfo) ? url : null;
    }
}
