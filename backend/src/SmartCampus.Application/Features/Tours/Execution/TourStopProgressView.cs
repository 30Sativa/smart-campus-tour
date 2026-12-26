namespace SmartCampus.Application.Features.Tours.Execution;

/// <summary>
/// One stop of a voting route for the Operator and the twin: <see cref="Progress"/> as on the Student page, <see cref="Order"/>
/// the 1-based order in which it was reached or skipped (null until then).
/// </summary>
public sealed record TourStopProgressView(Guid StopId, string Progress, int? Order, string? LockReason);
