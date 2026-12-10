using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record ListVersionedRoutesQuery(string? Search, Guid? MapVersionId, int Page = 1,
    int Size = 20, string Sort = "name", bool? IsActive = null) : IQuery<PagedResult<RouteRevisionView>>;
