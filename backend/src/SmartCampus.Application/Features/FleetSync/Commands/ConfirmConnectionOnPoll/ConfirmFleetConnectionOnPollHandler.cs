using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.FleetSync.Commands.ConfirmConnectionOnPoll;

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
