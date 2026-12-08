namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// An active ACCEPTED roster row; <see cref="Joined"/> is true once any browser session was opened for it.
/// <see cref="RevokedDuringTour"/> is true only if revoked before or while the Tour ended (not by post-tour 30-day retention).
/// </summary>
public sealed record EngagementRowData(Guid RowId, string RowType, bool Joined, bool RevokedDuringTour = false);
