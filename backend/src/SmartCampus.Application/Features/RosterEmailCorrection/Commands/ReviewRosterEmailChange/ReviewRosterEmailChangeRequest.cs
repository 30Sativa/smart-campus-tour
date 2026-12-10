using SmartCampus.Application.Common.Models;
using System.Text.Json;
using System.Security.Cryptography;
using System.Text;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Invitations;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Commands;

public sealed record ReviewRosterEmailChangeRequest(Guid RequestId, string ExpectedRequestRowVersion,
    string ExpectedTourRowVersion, string ExpectedRegistrationRowVersion, string ExpectedRowVersion,
    string? Reason = null);
