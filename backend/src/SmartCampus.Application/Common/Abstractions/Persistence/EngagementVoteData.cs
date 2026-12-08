namespace SmartCampus.Application.Common.Abstractions.Persistence;

public sealed record EngagementVoteData(Guid StopVisitId, Guid RowId, Guid? ChosenStopId);
