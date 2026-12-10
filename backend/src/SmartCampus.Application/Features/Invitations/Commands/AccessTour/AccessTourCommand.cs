using System.Globalization;
using System.Security.Cryptography;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations.Commands.AccessTour;

public sealed record AccessTourCommand(Guid TourId, string Operation, string? AccessCode, string? SessionToken,
    string? DeviceToken, string? ClientIp = null)
    : IRegistrationMutationCommand<StudentAccessResult>;
