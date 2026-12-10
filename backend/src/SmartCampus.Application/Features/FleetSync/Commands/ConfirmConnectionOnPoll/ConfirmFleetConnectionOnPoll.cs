using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.FleetSync.Commands.ConfirmConnectionOnPoll;

/// <summary>
/// ADR-0092 decision 13: the robot's authenticated command poll confirms its connection for the current key. Its own
/// statement, outside the poll's transaction (a poll that answers STREAM_NOT_CURRENT rolls back, the confirmation stays).
/// Deliberately not an ICommand: one conditional UPDATE, no UnitOfWork.
/// </summary>
public sealed record ConfirmFleetConnectionOnPoll(string RobotCode, byte[] VerifiedCredentialHash) : IRequest<bool>;

public sealed class ConfirmFleetConnectionOnPollHandler(IFleetRobotPollConfirmationStore store, TimeProvider clock,
    ILogger<ConfirmFleetConnectionOnPollHandler> logger) : IRequestHandler<ConfirmFleetConnectionOnPoll, bool>
{
    public async Task<bool> Handle(ConfirmFleetConnectionOnPoll request, CancellationToken ct)
    {
        try
        {
            return await store.TryRecordConnectionAsync(request.RobotCode, request.VerifiedCredentialHash, clock.GetUtcNow(), ct);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            // The poll itself still runs; the next poll tries again.
            logger.LogError(exception, "Command poll could not record the connection confirmation for robot {RobotCode}.", request.RobotCode);
            return false;
        }
    }
}
