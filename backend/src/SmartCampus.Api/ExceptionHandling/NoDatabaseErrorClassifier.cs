using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Api.ExceptionHandling;

/// <summary>For the SimulationPreview host, which runs without Infrastructure: no exception there comes from a database.</summary>
internal sealed class NoDatabaseErrorClassifier : IDatabaseErrorClassifier
{
    public int? GetProviderErrorNumber(Exception exception) => null;

    public ConflictException? TryTranslateUniqueViolation(Exception exception) => null;
}
