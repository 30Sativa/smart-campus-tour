namespace SmartCampus.Application.Common.Abstractions.Assistant;

/// <summary>One earlier turn of the same browser session, used only to resolve follow-up wording.</summary>
public sealed record AssistantTurn(string Question, string Answer);
