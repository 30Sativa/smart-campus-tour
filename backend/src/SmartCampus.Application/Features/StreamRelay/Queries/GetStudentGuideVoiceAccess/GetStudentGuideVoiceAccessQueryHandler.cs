using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.StreamRelay.Queries.GetStudentGuideVoiceAccess;

public sealed class GetStudentGuideVoiceAccessQueryHandler(IStudentAccessRepository access, IInvitationCodeService codes,
    InvitationSettings invitations, ITourTalkReader reader, StreamRelaySettings settings, GuideVoiceEntitlement entitlement,
    TimeProvider clock) : IRequestHandler<GetStudentGuideVoiceAccessQuery, GuideVoiceAccess>
{
    public async Task<GuideVoiceAccess> Handle(GetStudentGuideVoiceAccessQuery query, CancellationToken ct)
    {
        if (!invitations.Enabled || string.IsNullOrEmpty(query.SessionToken)) throw Invalid();
        var now = clock.GetUtcNow();
        var tokenHash = codes.Hash("browser-session:" + query.SessionToken);
        var session = await access.FindQuestionAccessAsync(query.TourId, tokenHash, now, ct) ?? throw Invalid();
        var tour = await reader.GetTourAsync(query.TourId, ct) ?? throw Invalid();
        TourTalkWindow.EnsureOpen(tour.State, tour.ScheduledStartAt, now);
        if (!settings.Enabled) throw GuideVoiceErrors.NotAvailable_();
        return entitlement.IssueListen(session.SessionId, query.TourId);
    }

    private static UnauthorizedException Invalid() =>
        new("Mã truy cập hoặc phiên không hợp lệ, đã hết hạn hoặc bị thu hồi.");
}
