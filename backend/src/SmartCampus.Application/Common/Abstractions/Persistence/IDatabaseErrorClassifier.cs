using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// Translates provider-specific database errors into Application-level conflict exceptions
/// and extracts provider error codes for safe diagnostic logging without leaking SQL dependencies into Api.
/// </summary>
public interface IDatabaseErrorClassifier
{
    int? GetProviderErrorNumber(Exception exception);

    ConflictException? TryTranslateUniqueViolation(Exception exception);
}
