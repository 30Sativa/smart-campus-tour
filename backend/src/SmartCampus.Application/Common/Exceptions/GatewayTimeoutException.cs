namespace SmartCampus.Application.Common.Exceptions;

/// <summary>A dependency did not answer within its time budget. Mapped to HTTP 504.</summary>
public sealed class GatewayTimeoutException(string message, string code) : Exception(message)
{
    public string Code { get; } = code;
}
