using MediatR;

namespace SmartCampus.Application.Features.FleetSync.Commands.ConfirmConnectionOnPoll;

/// <summary>
/// ADR-0092 decision 13: the robot's authenticated command poll confirms its connection for the current key. Its own
/// statement, outside the poll's transaction (a poll that answers STREAM_NOT_CURRENT rolls back, the confirmation stays).
/// Deliberately not an ICommand: one conditional UPDATE, no UnitOfWork.
/// </summary>
public sealed record ConfirmFleetConnectionOnPoll(string RobotCode, byte[] VerifiedCredentialHash) : IRequest<bool>;
