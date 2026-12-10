using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// "Ngừng sử dụng" for one map version (ADR-0041). Nothing is deleted: POIs, routes, Tours and checks on the version stay
/// readable, and every writer of new work refuses it with 409 MAP_VERSION_RETIRED until it is reopened.
/// </summary>
public sealed record RetireMapVersionCommand(Guid ActorUserId, Guid MapVersionId, RetireMapVersionRequest Request)
    : IPoiMutationCommand<MapVersionView>;
