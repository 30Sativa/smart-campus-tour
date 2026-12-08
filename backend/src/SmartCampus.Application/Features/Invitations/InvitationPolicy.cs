using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations;

public static class InvitationPolicy
{
    public static bool CanSend(Tour tour, GroupRegistration registration, Invitation invitation, DateTimeOffset now) =>
        invitation.RosterRow.ParticipationState == RosterParticipationStates.Accepted &&
        invitation.RosterRow.IsActive && invitation.ExpiresAt > now &&
        invitation.RevokedAt is null && tour.State is "SCHEDULED" or "READY" or "RUNNING";

    public static bool CanRevoke(Tour tour, GroupRegistration registration, Invitation invitation, DateTimeOffset now) =>
        invitation.RosterRow.ParticipationState == RosterParticipationStates.Accepted &&
        invitation.RosterRow.IsActive && invitation.ExpiresAt > now &&
        invitation.RevokedAt is null && (tour.State is "SCHEDULED" or "READY" or "RUNNING" ||
        tour.State == "CANCELLED" && tour.StartedAt is not null);

    /// <summary>
    /// Whether a viewer may enter or keep watching: the invitation is still sendable, or a started Tour was
    /// cancelled (fallback video) and the invitation is still revocable. Shared by AccessTour and viewer presence.
    /// </summary>
    public static bool CanEnter(Tour tour, GroupRegistration registration, Invitation invitation, DateTimeOffset now) =>
        CanSend(tour, registration, invitation, now) ||
        tour.State == "CANCELLED" && tour.StartedAt is not null && CanRevoke(tour, registration, invitation, now);

    public static bool CanReissue(Tour tour, GroupRegistration registration, Invitation invitation, DateTimeOffset now) =>
        invitation.RosterRow.ParticipationState == RosterParticipationStates.Accepted &&
        invitation.RosterRow.IsActive && invitation.ExpiresAt > now &&
        tour.State is "SCHEDULED" or "READY" or "RUNNING";

    public static void Require(bool allowed) {
        if (!allowed) throw new ConflictException("Lời mời không còn cho phép thao tác này. Tải lại để kiểm tra.", "INVITATION_UNAVAILABLE");
    }
}
