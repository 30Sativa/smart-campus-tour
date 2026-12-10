namespace SmartCampus.Application.Common.Abstractions.Assistant;

public interface IAiAssistantClient
{
    /// <summary>
    /// Returns the assistant's answer. Throws <c>ServiceUnavailableException</c> (AI_UNAVAILABLE) when the
    /// assistant is not configured, unreachable or overloaded, and <c>GatewayTimeoutException</c> (AI_TIMEOUT)
    /// when it does not answer within the configured budget.
    /// </summary>
    Task<AssistantAnswer> AnswerAsync(AssistantQuestion question, CancellationToken ct);
}
