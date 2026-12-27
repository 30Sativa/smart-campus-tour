namespace SmartCampus.Application.Features.Tours.Commands.SetTourAutoAdvance;

/// <summary>The Operator turns the automatic departure of a Tour on or off.</summary>
public sealed record SetTourAutoAdvanceRequest(bool Enabled);
