namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IDatabaseHealthChecker
{
    string ProviderName { get; }

    Task<bool> CanConnectAsync(CancellationToken cancellationToken);
}
