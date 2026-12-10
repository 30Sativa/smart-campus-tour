using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>"Mở lại" lifts only the stop; nothing else changes.</summary>
public sealed record ReopenMapVersionCommand(Guid ActorUserId, Guid MapVersionId, ReopenMapVersionRequest Request)
    : IPoiMutationCommand<MapVersionView>;
