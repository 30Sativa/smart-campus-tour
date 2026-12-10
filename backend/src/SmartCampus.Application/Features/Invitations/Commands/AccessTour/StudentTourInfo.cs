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

/// <summary>
/// <paramref name="HasFallbackVideo"/>: the Tour has a fallback video. Its address never reaches the browser (ADR-0063):
/// while the Tour runs the page asks <c>fallback-access</c> for a relay token instead.
/// </summary>
public sealed record StudentTourInfo(Guid TourId, string TourName, string TourState, DateTimeOffset ScheduledStartAt,
    DateTimeOffset InvitationExpiresAt, string RowType, bool HasFallbackVideo);
