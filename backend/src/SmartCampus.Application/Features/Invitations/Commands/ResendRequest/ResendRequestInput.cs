using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ResendRequest;

/// <summary><c>Reason</c> is required only for a Staff rejection.</summary>
public sealed record ResendRequestInput(Guid RequestId, string ExpectedRowVersion, string? Reason = null);
