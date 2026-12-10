using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record MapAreaOption(string AreaKey, string DisplayName, int ActiveVersionCount = 0);
