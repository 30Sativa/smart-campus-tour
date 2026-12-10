namespace SmartCampus.Application.Common.Exceptions;

/// <summary>A dependency the request needs is unavailable or overloaded. Mapped to HTTP 503.</summary>
public sealed class ServiceUnavailableException(string message, string code) : Exception(message)
{
    public string Code { get; } = code;
}
