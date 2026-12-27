using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Monitoring;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Infrastructure;
using SmartCampus.Infrastructure.Persistence;

namespace SmartCampus.IntegrationTests;

public sealed class InfrastructureDependencyInjectionTests
{
    [Fact]
    public void AddInfrastructure_UsesSameScopedDbContextForCommitBoundary()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] =
                    "Server=localhost,1433;Database=SmartCampusTests;Trusted_Connection=True;TrustServerCertificate=True;"
            })
            .Build();
        var services = new ServiceCollection();

        services.AddInfrastructure(configuration);

        using var provider = services.BuildServiceProvider();
        using var scope = provider.CreateScope();
        var concreteContext = scope.ServiceProvider
            .GetRequiredService<ApplicationDbContext>();
        var commitBoundary = scope.ServiceProvider
            .GetRequiredService<IApplicationDbContext>();

        Assert.Same(concreteContext, commitBoundary);
    }

    [Fact]
    public void AddInfrastructure_MissingConnectionString_FailsFast()
    {
        var configuration = new ConfigurationBuilder().Build();
        var services = new ServiceCollection();

        var exception = Assert.Throws<InvalidOperationException>(() =>
            services.AddInfrastructure(configuration));

        Assert.Contains("DefaultConnection", exception.Message);
    }

    [Fact]
    public void AddInfrastructure_ReadsFleetCommandsEnabled_OnlyWhenConfigured()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] = "Server=localhost,1433;Database=SmartCampusTests;Trusted_Connection=True;",
                ["FleetCommands:Enabled"] = "true"
            })
            .Build();

        using var provider = new ServiceCollection().AddInfrastructure(configuration).BuildServiceProvider();

        Assert.True(provider.GetRequiredService<FleetCommandSettings>().Enabled);
    }

    [Fact]
    public void AddInfrastructure_FleetCommandsDefaults_KeepTransportOff_WithAdr0042Limits()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] = "Server=localhost,1433;Database=SmartCampusTests;Trusted_Connection=True;"
            })
            .Build();
        // The host supplies configuration and logging in production.
        using var provider = new ServiceCollection().AddSingleton<IConfiguration>(configuration).AddLogging()
            .AddInfrastructure(configuration).BuildServiceProvider();

        var settings = provider.GetRequiredService<FleetCommandSettings>();
        Assert.False(settings.Enabled);
        Assert.Equal(TimeSpan.FromSeconds(2), settings.MaxTelemetryAge);
        Assert.Equal(TimeSpan.FromMinutes(15), settings.StartLateLimit);
        Assert.Equal(TimeSpan.FromMinutes(10), settings.StartEarlyLimit); // ADR-0050
        Assert.Equal(TimeSpan.FromSeconds(30), settings.AcceptWindow);
        // ADR-0098: 0.7 m shared by the POI check and the route test (0.5 m under ADR-0095), heading not checked. The
        // composition default once said 20° while the class said 180°.
        Assert.Equal(0.7, settings.ArrivalToleranceMeters);
        Assert.Equal(180.0, settings.ArrivalToleranceDegrees);
        // No per-user console tracking yet: presence is unknown, never connected.
        Assert.Null(provider.GetRequiredService<IOperatorConsolePresence>().IsConnected(Guid.NewGuid()));

        // Verification of monitoring and diagnostics DI registrations
        using var scope = provider.CreateScope();
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IInfrastructureMetricsCollector>());
        Assert.NotNull(provider.GetRequiredService<IRobotDiagnosticsStore>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IDatabaseHealthChecker>());
        Assert.NotNull(provider.GetRequiredService<IDatabaseErrorClassifier>());
        Assert.NotNull(provider.GetRequiredService<FleetSyncSettings>());
    }

    [Theory]
    [InlineData(null, 30)]   // Unset: quick Tours wait the default 30 minutes (ADR-0053).
    [InlineData("60", 60)]
    public void AddInfrastructure_ReadsTheShortNoticeOption(string? configured, int minutes)
    {
        var values = new Dictionary<string, string?>
        {
            ["ConnectionStrings:DefaultConnection"] = "Server=localhost,1433;Database=SmartCampusTests;Trusted_Connection=True;",
            ["Tours:Shifts:0:Code"] = "S1", ["Tours:Shifts:0:Name"] = "Ca sáng",
            ["Tours:Shifts:0:Start"] = "08:00", ["Tours:Shifts:0:End"] = "10:00",
            ["Tours:ShortNoticeMinLeadMinutes"] = configured
        };
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(values).Build();
        using var provider = new ServiceCollection().AddInfrastructure(configuration).BuildServiceProvider();

        var settings = provider.GetRequiredService<TourScheduleSettings>();
        Assert.Equal(TimeSpan.FromMinutes(minutes), settings.ShortNoticeMinLead);
    }
}
