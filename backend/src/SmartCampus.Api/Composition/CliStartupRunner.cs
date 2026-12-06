using SmartCampus.Api.Cli;
using SmartCampus.Infrastructure.Authentication.Seeding;

namespace SmartCampus.Api.Composition;

internal sealed record CliStartupPlan(
    bool ExitImmediately,
    int ExitCode,
    bool InitialAdminSeedRequested,
    string[] HostArguments,
    bool LocalSetupRequested,
    bool RegistrationLocal,
    bool StudentAiLocal,
    bool ReuseStudentAi,
    bool ReuseRegistration,
    bool LocalRealEmail);

internal static class CliStartupRunner
{
    private static readonly string[] LocalArguments =
    [
        StudentAiLocalCommand.Argument,
        RegistrationLocalCommand.Argument,
        LocalFixtureDatabase.ReuseStudentAi,
        LocalFixtureDatabase.ReuseRegistration,
        LocalFixtureDatabase.RealEmail
    ];

    public static async Task<(CliStartupPlan Plan, WebApplicationBuilder? Builder)> ParseAndPrepareAsync(string[] args)
    {
        var fleetProvisioning = FleetRobotProvisionCommand.Parse(args);
        if (fleetProvisioning.Error is not null)
        {
            Console.Error.WriteLine(fleetProvisioning.Error);
            return (Exit(2), null);
        }

        var hostArguments = fleetProvisioning.HostArguments;
        var studentAiLocal = hostArguments.Contains(StudentAiLocalCommand.Argument, StringComparer.Ordinal);
        var registrationLocal = hostArguments.Contains(RegistrationLocalCommand.Argument, StringComparer.Ordinal);
        var reuseStudentAi = hostArguments.Contains(LocalFixtureDatabase.ReuseStudentAi, StringComparer.Ordinal);
        var reuseRegistration = hostArguments.Contains(LocalFixtureDatabase.ReuseRegistration, StringComparer.Ordinal);
        var localRealEmail = hostArguments.Contains(LocalFixtureDatabase.RealEmail, StringComparer.Ordinal);
        var localSetupRequested = studentAiLocal || registrationLocal || reuseStudentAi || reuseRegistration || localRealEmail;

        var filteredArgs = hostArguments.Where(arg => !LocalArguments.Contains(arg, StringComparer.Ordinal)).ToArray();
        var initialAdminSeedCommand = InitialAdminSeedCommand.Parse(filteredArgs);
        var demoPoiSeedCommand = DemoPoiSeedCommand.Parse(initialAdminSeedCommand.GetHostArguments());
        var builder = WebApplication.CreateBuilder(fleetProvisioning.Requested ? [] : demoPoiSeedCommand.GetHostArguments());

        if (fleetProvisioning.Requested)
        {
            var code = await FleetRobotProvisionCommand.RunAsync(builder.Configuration, fleetProvisioning.RobotCode!);
            return (Exit(code), null);
        }

        if (localSetupRequested)
        {
            try
            {
                if (initialAdminSeedCommand.Requested || demoPoiSeedCommand.Requested ||
                    new[] { studentAiLocal, registrationLocal, reuseStudentAi, reuseRegistration }.Count(value => value) != 1)
                    throw new StudentAiLocalSetupException("Run local setup separately from other seed commands.");
                if (localRealEmail && !registrationLocal && !reuseRegistration)
                    throw new StudentAiLocalSetupException("Real email requires the local registration fixture.");

                if (registrationLocal || reuseRegistration)
                {
                    builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
                    {
                        ["Invitations:EmailWorkerEnabled"] = localRealEmail ? "true" : "false"
                    });
                    if (!localRealEmail)
                    {
                        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
                        {
                            ["Resend:ApiKey"] = "local-disabled-email-worker",
                            ["Resend:From"] = "CampusTour <noreply@example.test>"
                        });
                    }
                }

                if (registrationLocal) await RegistrationLocalCommand.PrepareAsync(builder);
                else if (studentAiLocal) await StudentAiLocalCommand.PrepareAsync(builder);
                else LocalFixtureDatabase.Validate(
                    builder,
                    reuseStudentAi ? StudentAiLocalCommand.DatabasePrefix : RegistrationLocalCommand.DatabasePrefix,
                    reuse: true);
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine(exception is StudentAiLocalSetupException
                    ? exception.Message
                    : $"Local setup failed ({exception.GetType().Name}). Check local SQL Server access, schema and filesystem permissions.");
                return (Exit(1), null);
            }
        }

        if (demoPoiSeedCommand.Requested)
        {
            var code = await demoPoiSeedCommand.RunAsync(builder, initialAdminSeedCommand.Requested);
            return (Exit(code), null);
        }

        var plan = new CliStartupPlan(
            ExitImmediately: false,
            ExitCode: 0,
            InitialAdminSeedRequested: initialAdminSeedCommand.Requested,
            HostArguments: demoPoiSeedCommand.GetHostArguments(),
            LocalSetupRequested: localSetupRequested,
            RegistrationLocal: registrationLocal,
            StudentAiLocal: studentAiLocal,
            ReuseStudentAi: reuseStudentAi,
            ReuseRegistration: reuseRegistration,
            LocalRealEmail: localRealEmail);

        return (plan, builder);
    }

    public static async Task<int> RunInitialAdminSeedAsync(WebApplication app, IConfiguration configuration)
    {
        var username = RequireSetting(configuration["InitialAdminSeed:Username"], "InitialAdminSeed:Username");
        var password = RequireSetting(configuration["InitialAdminSeed:Password"], "InitialAdminSeed:Password");
        var fullName = RequireSetting(configuration["InitialAdminSeed:FullName"], "InitialAdminSeed:FullName");

        try
        {
            await using var scope = app.Services.CreateAsyncScope();
            var result = await scope.ServiceProvider
                .GetRequiredService<InitialAdminSeeder>()
                .SeedAsync(username, password, fullName);

            Console.WriteLine(result == InitialAdminSeedResult.Created
                ? "Initial Admin seeded."
                : "Initial Admin already exists; skipped.");
            return 0;
        }
        catch (InitialAdminSeedConflictException exception)
        {
            Console.Error.WriteLine($"Initial Admin seed conflict: {exception.Message}");
            return 1;
        }
    }

    private static CliStartupPlan Exit(int code) =>
        new(true, code, false, [], false, false, false, false, false, false);

    private static string RequireSetting(string? value, string key) =>
        string.IsNullOrWhiteSpace(value)
            ? throw new InvalidOperationException($"Required initial-admin seed setting '{key}' is missing or blank.")
            : value;
}
