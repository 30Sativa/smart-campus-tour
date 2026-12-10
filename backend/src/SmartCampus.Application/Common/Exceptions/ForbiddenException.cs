namespace SmartCampus.Application.Common.Exceptions;

/// <summary>
/// The account is known but is not allowed to access the system or this action. Mapped to HTTP 403; a non-null
/// <see cref="Code"/> is returned as <c>errors.code</c> so the web can tell one refusal from another.
/// </summary>
public sealed class ForbiddenException(string message, string? code = null) : Exception(message)
{
    public string? Code { get; } = code;
}
