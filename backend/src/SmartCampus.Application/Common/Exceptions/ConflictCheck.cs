namespace SmartCampus.Application.Common.Exceptions;

/// <summary>One row of a full checklist returned with a conflict, such as a Start check (ADR-0042).</summary>
public sealed record ConflictCheck(string Id, bool Passed, string Source, string Detail);
