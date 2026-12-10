using SmartCampus.Application.Common.Models;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Tours.Commands.SkipTourStop;

/// <summary><paramref name="Confirmation"/> is required only when skipping from the start, which is also the departure.</summary>
public sealed record SkipTourStopRequest(Guid RequestId, string ExpectedRowVersion, TourStartConfirmation? Confirmation = null);
