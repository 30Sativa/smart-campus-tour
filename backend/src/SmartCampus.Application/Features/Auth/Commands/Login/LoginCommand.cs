using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Auth.Commands.Login;

public sealed record LoginCommand(string Username, string Password) : ICommand<AuthSessionResult>, IAccountTransactionRequest;
