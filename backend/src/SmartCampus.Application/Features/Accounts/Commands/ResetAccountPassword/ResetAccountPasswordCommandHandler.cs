using System.Text.Json.Serialization;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Accounts.Commands.ResetAccountPassword;

/// <summary>
/// Admin reset of a managed account's password (ADR-0058). Like a self-service change it revokes every
/// refresh token of the account; issued access tokens stay valid until they expire. The password is never
/// written to the audit row or returned.
/// </summary>
public sealed class ResetAccountPasswordCommandHandler(
    IAccountRepository accountRepository,
    IPasswordHasher passwordHasher,
    TimeProvider timeProvider)
    : IRequestHandler<ResetAccountPasswordCommand, Unit>
{
    public async Task<Unit> Handle(ResetAccountPasswordCommand request, CancellationToken cancellationToken)
    {
        var user = await accountRepository.FindForManagementAsync(request.Id, cancellationToken)
            ?? throw new NotFoundException("Account was not found.");

        AccountRoles.EnsureManaged(user.UserRoles.Select(userRole => userRole.Role));
        AccountVersion.EnsureCurrent(user.CreatedAt, user.UpdatedAt, request.Request.ExpectedRowVersion);

        var now = AccountVersion.NextStamp(timeProvider.GetUtcNow(), user.CreatedAt, user.UpdatedAt);
        user.PasswordHash = passwordHasher.Hash(request.Request.NewPassword);
        user.UpdatedAt = now;
        foreach (var token in user.RefreshTokens.Where(token => token.RevokedAt is null))
            token.RevokedAt = now;

        accountRepository.AddAuditLog(new AuditLog
        {
            ActorUserId = request.ActorUserId,
            Action = "PASSWORD_RESET_BY_ADMIN",
            EntityType = "User",
            EntityId = user.Id.ToString("D"),
            OccurredAt = now
        });

        return Unit.Value;
    }
}
