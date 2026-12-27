namespace SmartCampus.Application.Features.Tours.Voting;

/// <summary>A route stop as the chooser sees it.</summary>
public sealed record NextStopOption(Guid StopId, int StopOrder);
