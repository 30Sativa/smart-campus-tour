namespace SmartCampus.Application.Features.Tours;

/// <summary>A route stop as the chooser sees it.</summary>
public sealed record NextStopOption(Guid StopId, int StopOrder);
