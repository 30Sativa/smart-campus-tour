using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;

namespace SmartCampus.Application.Features.Auth.Commands.LogoutAll;

public sealed class LogoutAllCommandHandler(
    IAuthRepository authRepository,
    TimeProvider timeProvider)
    : IRequestHandler<LogoutAllCommand, Unit>
{
    public async Task<Unit> Handle(
        LogoutAllCommand request,
        CancellationToken cancellationToken)
    {
        var user = await authRepository.LockUserAsync(request.UserId, cancellationToken);
        if (user is null) return Unit.Value;

        var now = timeProvider.GetUtcNow();
        foreach (var token in await authRepository.ListUnrevokedRefreshTokensAsync(user.Id, cancellationToken))
            token.RevokedAt = now;

        return Unit.Value;
    }
}
