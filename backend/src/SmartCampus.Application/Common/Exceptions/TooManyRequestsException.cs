namespace SmartCampus.Application.Common.Exceptions;

/// <summary>The caller exceeded a per-session or per-client limit. Mapped to HTTP 429.</summary>
public sealed class TooManyRequestsException(string message, string code = "RATE_LIMITED") : Exception(message)
{
    public string Code { get; } = code;
}
