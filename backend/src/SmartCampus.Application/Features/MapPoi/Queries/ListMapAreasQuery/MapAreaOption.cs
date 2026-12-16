using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.MapPoi;

/// <param name="CanDelete">
/// Nothing refers to the area yet, so "Xóa khu vực" may be offered. A hint for the button only: the delete counts again.
/// </param>
/// <param name="VersionCount">Every version of the area, retired ones included; 0 is an area with no map yet.</param>
/// <param name="DeleteBlockedBy">
/// What keeps the area from being deleted, one entry per kind with its count (the same counts as the 409
/// AREA_HAS_DATA blockers); empty when <paramref name="CanDelete"/>.
/// </param>
public sealed record MapAreaOption(string AreaKey, string DisplayName, int ActiveVersionCount = 0, bool CanDelete = false,
    int VersionCount = 0, IReadOnlyList<MapAreaDeleteBlocker>? DeleteBlockedBy = null);

/// <summary>One kind of row that refers to a map area (code as in AREA_HAS_DATA: MAP_ASSIGNMENT, POI, ROUTE, ...).</summary>
public sealed record MapAreaDeleteBlocker(string Code, int Count);
