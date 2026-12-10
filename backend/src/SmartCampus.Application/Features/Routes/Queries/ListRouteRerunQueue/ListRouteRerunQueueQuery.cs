using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>Current revisions whose effective PASS was measured before dwell was included, so they cannot be scheduled (ADR-0048).</summary>
public sealed record ListRouteRerunQueueQuery() : IRequest<IReadOnlyList<RouteRevisionView>>;
