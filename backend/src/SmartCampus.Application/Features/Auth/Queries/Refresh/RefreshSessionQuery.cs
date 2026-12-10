using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Authentication;

namespace SmartCampus.Application.Features.Auth.Queries.Refresh;

public sealed record RefreshSessionQuery(string? RefreshToken) : IQuery<AuthSessionResult>, IAccountTransactionRequest
{
    public bool RequiresAccountTransaction => !string.IsNullOrWhiteSpace(RefreshToken);
}
