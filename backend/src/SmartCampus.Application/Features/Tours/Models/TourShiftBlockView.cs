namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>The Admin block closing a shift; <see cref="Scope"/> says whether it covers the whole day.</summary>
public sealed record TourShiftBlockView(Guid Id, string Scope, string Reason);
