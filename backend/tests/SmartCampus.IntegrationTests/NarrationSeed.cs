using MediatR;
using SmartCampus.Application.Features.MapPoi.Commands.ApprovePoiNarration;
using SmartCampus.Application.Features.MapPoi.Commands.SavePoiNarrationDraft;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// Gives a POI approved narration through the real commands (ADR-0060), as every route revision now needs. The
/// approver must differ from the author; the Staff-only role is enforced by the controller, not by these commands.
/// </summary>
internal static class NarrationSeed
{
    /// <summary>
    /// A POI made with the form already holds narration draft 1 (ADR-0079): the author edits that draft to
    /// <paramref name="text"/> and another Staff approves it.
    /// </summary>
    public static Task<PoiNarrationRevisionView> ApproveAsync(
        Func<IRequest<PoiNarrationRevisionView>, Task<PoiNarrationRevisionView>> send,
        Guid authorId, Guid approverId, PoiProposalView proposal, string text = "Đây là điểm tham quan.") =>
        ApproveAsync(send, authorId, approverId, proposal.Id, text, proposal.Narration?.Draft?.RowVersion);

    /// <summary><paramref name="draftRowVersion"/>: the POI's current draft, edited in place; null writes a new draft.</summary>
    public static async Task<PoiNarrationRevisionView> ApproveAsync(
        Func<IRequest<PoiNarrationRevisionView>, Task<PoiNarrationRevisionView>> send,
        Guid authorId, Guid approverId, Guid proposalId, string text = "Đây là điểm tham quan.", string? draftRowVersion = null)
    {
        var draft = await send(new SavePoiNarrationDraftCommand(authorId, proposalId, new(Guid.NewGuid(), draftRowVersion, text, null)));
        return await send(new ApprovePoiNarrationCommand(approverId, proposalId, draft.RevisionNumber, new(Guid.NewGuid(), draft.RowVersion)));
    }
}
