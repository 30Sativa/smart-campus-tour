using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Routes.Queries.ListVersionedRoutes;

public sealed record ListVersionedRoutesQuery(string? Search, Guid? MapVersionId, int Page = 1,
    int Size = 20, string Sort = "name", bool? IsActive = null) : IQuery<PagedResult<RouteRevisionView>>;
