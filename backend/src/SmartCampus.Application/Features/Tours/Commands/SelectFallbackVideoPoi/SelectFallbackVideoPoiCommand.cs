using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SelectFallbackVideoPoi;

/// <summary>
/// ADR-0075 stage 2 (update 2026-12-04): while Viewers watch the fallback video, the Operator chooses the POI the
/// recording plays from; the relay jumps to that POI's mark. The robot's progress never moves the recording.
/// </summary>
public sealed record SelectFallbackVideoPoiCommand(Guid Id, Guid Actor, Guid RevisionStopId) : ITourMutationCommand<TourMutationResult>;
