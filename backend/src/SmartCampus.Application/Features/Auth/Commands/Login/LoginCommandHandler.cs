using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Auth.Commands.Login;

public sealed class LoginCommandHandler(
    IAuthRepository authRepository,
    IPasswordHasher passwordHasher,
    IUsernameNormalizer usernameNormalizer,
    IAuthTokenService authTokenService,
    TimeProvider timeProvider,
    LoginAttemptGate attempts)
    : IRequestHandler<LoginCommand, AuthSessionResult>
{
    public const int MaxActiveRefreshTokensPerAccount = 3;
    private static readonly TimeSpan RefreshTokenLifetime = TimeSpan.FromDays(7);

    public async Task<AuthSessionResult> Handle(
        LoginCommand request,
        CancellationToken cancellationToken)
    {
        var normalizedUsername = usernameNormalizer.Normalize(request.Username);
        attempts.Enter(normalizedUsername);
        var user = await authRepository.FindUserByNormalizedUsernameAsync(
            normalizedUsername,
            cancellationToken);

        if (user is null || !passwordHasher.Verify(request.Password, user.PasswordHash))
            throw new UnauthorizedException("Invalid username or password.");

        // Hash outside the root lock, then revalidate the current snapshot before issuing credentials.
        var current = await authRepository.LockUserAsync(user.Id, cancellationToken);
        if (current is null || current.PasswordHash != user.PasswordHash)
            throw new UnauthorizedException("Invalid username or password.");
        user = current;
        if (!user.IsActive)
            throw new ForbiddenException("Account cannot access the system.");

        var role = ApplicationRoles.Resolve(user.UserRoles.Select(userRole => userRole.Role));
        var now = timeProvider.GetUtcNow();
        // Up to 3 live sessions per account (e.g. laptop + phone + backup); a 4th login revokes the oldest live token.
        var livePrevious = (await authRepository.ListUnrevokedRefreshTokensAsync(user.Id, cancellationToken))
            .Where(token => token.ExpiresAt > now)
            .OrderBy(token => token.CreatedAt)
            .ThenBy(token => token.Id)
            .ToList();
        var revokeCount = livePrevious.Count - (MaxActiveRefreshTokensPerAccount - 1);
        for (var i = 0; i < revokeCount; i++)
            livePrevious[i].RevokedAt = now;

        var refreshToken = authTokenService.CreateRefreshToken();
        var refreshExpiresAt = now.Add(RefreshTokenLifetime);

        authRepository.AddRefreshToken(new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            TokenHash = authTokenService.HashRefreshToken(refreshToken),
            CreatedAt = now,
            ExpiresAt = refreshExpiresAt
        });

        return new AuthSessionResult(
            user.Id,
            user.Username,
            role,
            authTokenService.IssueAccessToken(user.Id, role, now),
            refreshToken,
            refreshExpiresAt);
    }
}
