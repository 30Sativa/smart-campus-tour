using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk;

namespace SmartCampus.Application.Features.StreamRelay;

public sealed class GetStaffGuideVoiceAccessQueryHandler(ITourTalkReader reader, StreamRelaySettings settings,
    GuideVoiceEntitlement entitlement, TimeProvider clock) : IRequestHandler<GetStaffGuideVoiceAccessQuery, GuideVoiceAccess>
{
    public async Task<GuideVoiceAccess> Handle(GetStaffGuideVoiceAccessQuery query, CancellationToken ct)
    {
        var tour = await reader.GetTourAsync(query.TourId, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        if (tour.OperatorUserId != query.Actor)
            throw new ForbiddenException("Chỉ người vận hành được giao cho Tour mới nói chuyện với người xem được.");
        TourTalkWindow.EnsureOpen(tour.State, tour.ScheduledStartAt, clock.GetUtcNow());
        if (!settings.Enabled) throw GuideVoiceErrors.NotAvailable_();
        return entitlement.IssuePublish(query.Actor, query.TourId);
    }
}
