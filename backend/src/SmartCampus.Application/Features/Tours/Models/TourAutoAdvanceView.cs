namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>The Operator's automatic departure switch; <see cref="BlockedReason"/> says why this visit's attempt did not leave.</summary>
public sealed record TourAutoAdvanceView(bool Enabled, string? BlockedReason);
