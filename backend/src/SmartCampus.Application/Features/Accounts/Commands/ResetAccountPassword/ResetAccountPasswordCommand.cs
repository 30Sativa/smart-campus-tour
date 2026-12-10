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

public sealed record ResetAccountPasswordCommand(Guid Id, Guid ActorUserId, ResetAccountPasswordRequest Request)
    : ICommand<Unit>, IAccountTransactionRequest;
