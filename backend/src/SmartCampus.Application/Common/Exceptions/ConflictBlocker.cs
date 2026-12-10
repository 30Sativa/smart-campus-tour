namespace SmartCampus.Application.Common.Exceptions;

/// <summary>One failed precondition of a checklist conflict, such as a READY blocker.</summary>
public sealed record ConflictBlocker(string Code, string Message);
