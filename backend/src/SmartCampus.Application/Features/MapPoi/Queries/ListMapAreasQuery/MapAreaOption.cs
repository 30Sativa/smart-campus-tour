using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.MapPoi;

/// <param name="CanDelete">
/// Nothing refers to the area yet, so "Xóa khu vực" may be offered. A hint for the button only: the delete counts again.
/// </param>
public sealed record MapAreaOption(string AreaKey, string DisplayName, int ActiveVersionCount = 0, bool CanDelete = false);
