using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// ADR-0102: deletes a POI for good while no route revision stops at any of its revisions (retired routes included), with
/// its revisions, submissions, verification records, robot check runs, import receipts and narration revisions. Otherwise
/// 409 POI_IN_ROUTE naming the routes: the POI can only be retired. Discarded and retired POIs are deleted the same way.
/// </summary>
public sealed record DeletePoiProposalCommand(Guid ActorUserId, Guid ProposalId)
    : IPoiMutationCommand<DeletePoiProposalResult>, IPoiQueueCommand;

public sealed class DeletePoiProposalCommandValidator : AbstractValidator<DeletePoiProposalCommand>
{
    public DeletePoiProposalCommandValidator()
    {
        RuleFor(c => c.ActorUserId).NotEmpty();
        RuleFor(c => c.ProposalId).NotEmpty();
    }
}

public sealed class DeletePoiProposalCommandHandler(IPoiProposalRepository proposals, TimeProvider clock)
    : IRequestHandler<DeletePoiProposalCommand, DeletePoiProposalResult>
{
    public const string InRouteCode = "POI_IN_ROUTE";
    public const string DeletedAudit = "POI_PROPOSAL_DELETED";

    public async Task<DeletePoiProposalResult> Handle(DeletePoiProposalCommand command, CancellationToken ct)
    {
        // The same row lock as revise, submit, check, import, narration, discard, retire and SaveRouteRevision.
        var proposal = await proposals.LockProposalAsync(command.ProposalId, ct)
            ?? throw new NotFoundException("POI proposal", command.ProposalId);
        var routes = (await proposals.ListRoutesUsingProposalsAsync([proposal.Id], ct)).Select(use => use.RouteName).ToArray();
        if (routes.Length > 0)
            throw new ConflictException($"Đã dùng trong tuyến {string.Join(", ", routes)}, chỉ ngừng sử dụng được.", InRouteCode,
                blockers: routes.Select(name => new ConflictBlocker("ROUTE", name)).ToArray());

        var name = (await proposals.FindCurrentRevisionAsync(proposal.Id, ct))?.Name ?? "";
        var counts = await proposals.CountProposalDeletionAsync(proposal.Id, ct);
        await proposals.DeleteProposalAsync(proposal.Id, ct);
        proposals.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = DeletedAudit,
            EntityType = "PoiProposal",
            EntityId = proposal.Id.ToString("D"),
            ResultCode = "DELETED",
            OccurredAt = clock.GetUtcNow(),
            DataJson = JsonSerializer.Serialize(new { Name = name, RevisionCount = counts.Revisions, CheckRunCount = counts.CheckRuns })
        });
        return new(proposal.Id, name, counts.Revisions, counts.CheckRuns);
    }
}
