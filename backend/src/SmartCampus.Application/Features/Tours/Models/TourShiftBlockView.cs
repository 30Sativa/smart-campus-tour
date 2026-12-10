using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>The Admin block closing a shift; <see cref="Scope"/> says whether it covers the whole day.</summary>
public sealed record TourShiftBlockView(Guid Id, string Scope, string Reason);
