using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Auth.Commands.LogoutAll;

public sealed record LogoutAllCommand(Guid UserId) : ICommand<Unit>, IAccountTransactionRequest;
