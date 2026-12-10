using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Tours.Commands.ContinueTourAfterRestart;

public sealed record ContinueTourAfterRestartRequest(Guid RequestId, string ExpectedRowVersion);
