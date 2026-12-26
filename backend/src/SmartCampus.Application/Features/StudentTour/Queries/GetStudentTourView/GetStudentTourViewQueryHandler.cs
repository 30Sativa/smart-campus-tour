using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Tours.VideoMode;
using SmartCampus.Application.Features.Tours.Voting;

namespace SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourView;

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
        if (await votes.FindVotingRouteAsync(query.TourId, ct) is not { } route) return new StudentTourView(stops, progress, null, now, data.MapKey, data.Map, data.Model);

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
        return new StudentTourView(stops, progress, ballot, now, data.MapKey, data.Map, data.Model);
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
