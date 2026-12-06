using SmartCampus.Api;
using SmartCampus.Api.ApiDocumentation;
using SmartCampus.Application;
using SmartCampus.Api.ExceptionHandling;
using SmartCampus.Infrastructure;
using SmartCampus.Infrastructure.Authentication.Jwt;
using SmartCampus.Infrastructure.Authentication.Seeding;
using SmartCampus.Infrastructure.Persistence;
using SmartCampus.Api.Hubs;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authentication;
using System.Threading.RateLimiting;

var fleetProvisioning = FleetRobotProvisionCommand.Parse(args);
if (fleetProvisioning.Error is not null)
{
    Console.Error.WriteLine(fleetProvisioning.Error);
    Environment.ExitCode = 2;
    return;
}

var hostArguments = fleetProvisioning.HostArguments;
var studentAiLocal = hostArguments.Contains(StudentAiLocalCommand.Argument, StringComparer.Ordinal);
var registrationLocal = hostArguments.Contains(RegistrationLocalCommand.Argument, StringComparer.Ordinal);
var reuseStudentAi = hostArguments.Contains(LocalFixtureDatabase.ReuseStudentAi, StringComparer.Ordinal);
var reuseRegistration = hostArguments.Contains(LocalFixtureDatabase.ReuseRegistration, StringComparer.Ordinal);
var localRealEmail = hostArguments.Contains(LocalFixtureDatabase.RealEmail, StringComparer.Ordinal);
var localArguments = new[] { StudentAiLocalCommand.Argument, RegistrationLocalCommand.Argument,
    LocalFixtureDatabase.ReuseStudentAi, LocalFixtureDatabase.ReuseRegistration, LocalFixtureDatabase.RealEmail };
var initialAdminSeedCommand = InitialAdminSeedCommand.Parse(hostArguments.Where(argument => !localArguments.Contains(argument, StringComparer.Ordinal)).ToArray());
var demoPoiSeedCommand = DemoPoiSeedCommand.Parse(initialAdminSeedCommand.GetHostArguments());
var builder = WebApplication.CreateBuilder(fleetProvisioning.Requested ? [] : demoPoiSeedCommand.GetHostArguments());
if (fleetProvisioning.Requested)
{
    Environment.ExitCode = await FleetRobotProvisionCommand.RunAsync(builder.Configuration, fleetProvisioning.RobotCode!);
    return;
}
if (studentAiLocal || registrationLocal || reuseStudentAi || reuseRegistration || localRealEmail)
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
                builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Resend:ApiKey"] = "local-disabled-email-worker",
                    ["Resend:From"] = "CampusTour <noreply@example.test>"
                });
        }
        if (registrationLocal) await RegistrationLocalCommand.PrepareAsync(builder);
        else if (studentAiLocal) await StudentAiLocalCommand.PrepareAsync(builder);
        else LocalFixtureDatabase.Validate(builder,
            reuseStudentAi ? StudentAiLocalCommand.DatabasePrefix : RegistrationLocalCommand.DatabasePrefix, reuse: true);
    }
    catch (Exception exception)
    {
        Console.Error.WriteLine(exception is StudentAiLocalSetupException ? exception.Message
            : $"Local setup failed ({exception.GetType().Name}). Check local SQL Server access, schema and filesystem permissions.");
        Environment.ExitCode = 1;
        return;
    }
}
if (demoPoiSeedCommand.Requested)
{
    Environment.ExitCode = await demoPoiSeedCommand.RunAsync(builder, initialAdminSeedCommand.Requested);
    return;
}

var simulationPreviewEnabled = builder.Environment.IsDevelopment() &&
    builder.Configuration.GetValue<bool>("SimulationPreview:Enabled");

// Validate authentication configuration before the normal HTTP host starts.
// The explicit seed command and isolated preview mode do not use HTTP auth.
if (!initialAdminSeedCommand.Requested && !simulationPreviewEnabled)
    _ = new JwtTokenSettings(builder.Configuration).CreateSigningKey();

// Register application services and the selected persistence provider.
builder.Services.AddApplication();
if (initialAdminSeedCommand.Requested || !simulationPreviewEnabled)
    builder.Services.AddInfrastructure(builder.Configuration);
if (!initialAdminSeedCommand.Requested && !simulationPreviewEnabled)
{
    builder.Services.AddHttpClient<SmartCampus.Application.Common.Abstractions.Invitations.IInvitationEmailSender,
        SmartCampus.Infrastructure.Integrations.Invitations.ResendInvitationEmailSender>(client =>
        client.Timeout = TimeSpan.FromSeconds(20));
    builder.Services.AddSingleton<SmartCampus.Api.Invitations.TourCancelNoticeDispatcher>();
    builder.Services.AddSingleton<SmartCampus.Api.Invitations.InvitationRevokeNoticeDispatcher>();
    builder.Services.AddSingleton<SmartCampus.Api.Invitations.RosterExpiryNoticeDispatcher>();
    if (builder.Configuration.GetValue<bool?>("Invitations:EmailWorkerEnabled") != false)
        builder.Services.AddHostedService<SmartCampus.Api.Invitations.InvitationEmailWorker>();
    // Recovery first: it must finish before the server, and before the first sweep.
    builder.Services.AddHostedService<SmartCampus.Api.Hubs.FleetCommandRestartRecovery>();
    builder.Services.AddHostedService<SmartCampus.Api.Hubs.FleetCommandSweeper>();
    builder.Services.AddHostedService<SmartCampus.Api.Tours.TourAutoCancelWorker>();
    builder.Services.AddHostedService<SmartCampus.Api.Tours.TourAutoAdvanceWorker>();
    builder.Services.AddHostedService<SmartCampus.Api.Tours.RosterExpiryWorker>();
    builder.Services.AddHostedService<SmartCampus.Api.Tours.PersonalDataRetentionWorker>();
}
if (initialAdminSeedCommand.Requested || !simulationPreviewEnabled)
{
    // Application handlers are validated during bootstrap too; registering the
    // optional client does not send requests or enable Student Q&A.
    // Student private Q&A (docs/architecture.md §7.1): opt-in via AiAssistant:BaseUrl, validated at startup.
    builder.Services.AddSingleton(new SmartCampus.Infrastructure.Integrations.Assistant.AiAssistantConfiguration(builder.Configuration));
    builder.Services.AddHttpClient<SmartCampus.Application.Common.Abstractions.Assistant.IAiAssistantClient,
        SmartCampus.Infrastructure.Integrations.Assistant.HttpAiAssistantClient>(client =>
        client.Timeout = TimeSpan.FromSeconds(20));
    // ADR-0081 narration audio: opt-in via AzureSpeech:Region and AzureSpeech:Key, validated at startup. A singleton,
    // so the spoken files it keeps survive between requests; pooled connections still pick up DNS changes.
    var azureSpeech = new SmartCampus.Infrastructure.Integrations.Speech.AzureSpeechConfiguration(builder.Configuration);
    builder.Services.AddSingleton<SmartCampus.Application.Common.Abstractions.Speech.INarrationSpeech>(services =>
        new SmartCampus.Infrastructure.Integrations.Speech.AzureNarrationSpeech(
            new HttpClient(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) }), azureSpeech,
            services.GetRequiredService<ILogger<SmartCampus.Infrastructure.Integrations.Speech.AzureNarrationSpeech>>()));
}

// The opt-in Gazebo preview is isolated in Hubs/SimulationPreviewExtensions.cs.
builder.Services.AddSimulationPreview();
builder.Host.UseSimulationPreviewServiceValidation(simulationPreviewEnabled);
if (!simulationPreviewEnabled)
    builder.Services.AddFleetSync(builder.Configuration);

// Register HTTP endpoints, error responses, and the opt-in API document.
builder.Services.AddControllers().UseBaseResponseForInvalidModelState();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();
builder.Services.AddApiDocumentation(simulationPreviewEnabled);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, ct) => await context.HttpContext.Response.WriteAsJsonAsync(
        new SmartCampus.Api.Common.Responses.BaseResponse<object> {
            Success = false, Message = "Bạn đã thử quá nhiều lần. Đợi một phút rồi thử lại.",
            Errors = new { code = "RATE_LIMITED" }
        }, ct);
    options.AddPolicy("InvitationJoin", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("AccountLogin", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    var fleetSyncPermitLimit = builder.Configuration.GetValue<int?>("FleetSync:RateLimit:PermitLimit") ?? 600;
    var fleetSyncWindowSeconds = builder.Configuration.GetValue<int?>("FleetSync:RateLimit:WindowSeconds") ?? 60;
    if (fleetSyncPermitLimit <= 0 || fleetSyncWindowSeconds <= 0)
        throw new InvalidOperationException("FleetSync rate-limit permit limit and window must be positive.");
    options.AddPolicy("FleetSync", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        { PermitLimit = fleetSyncPermitLimit, Window = TimeSpan.FromSeconds(fleetSyncWindowSeconds), QueueLimit = 0 }));
    // ADR-0045: head buttons repeat JOG about 5 times a second and the robot polls again after each delivery.
    var fleetHeadPermitLimit = builder.Configuration.GetValue<int?>("FleetHead:RateLimit:PermitLimit") ?? 1200;
    var fleetHeadWindowSeconds = builder.Configuration.GetValue<int?>("FleetHead:RateLimit:WindowSeconds") ?? 60;
    if (fleetHeadPermitLimit <= 0 || fleetHeadWindowSeconds <= 0)
        throw new InvalidOperationException("FleetHead rate-limit permit limit and window must be positive.");
    options.AddPolicy(SmartCampus.Api.Controllers.FleetHeadRateLimit.Policy, context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        { PermitLimit = fleetHeadPermitLimit, Window = TimeSpan.FromSeconds(fleetHeadWindowSeconds), QueueLimit = 0 }));
    // ADR-0055: the relay asks once per connection and its reaper once per open session every 5 s, from one host.
    options.AddPolicy(SmartCampus.Api.Controllers.StreamRelayRateLimit.Policy, context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        { PermitLimit = 1200, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    // Student AI questions, before the session cookie is looked up: a flood with made-up cookies would otherwise cost a
    // database read each. Per IP and generous, because a whole class can share one school IP (30 Viewers x 6 a minute);
    // the per-session limit of StudentQuestionGate stays the real Viewer limit.
    var studentQuestionsPermitLimit = builder.Configuration.GetValue<int?>("StudentQuestions:RateLimit:PermitLimit") ?? 300;
    var studentQuestionsWindowSeconds = builder.Configuration.GetValue<int?>("StudentQuestions:RateLimit:WindowSeconds") ?? 60;
    if (studentQuestionsPermitLimit <= 0 || studentQuestionsWindowSeconds <= 0)
        throw new InvalidOperationException("StudentQuestions rate-limit permit limit and window must be positive.");
    options.AddPolicy(SmartCampus.Api.Controllers.StudentQuestionsRateLimit.Policy, context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        { PermitLimit = studentQuestionsPermitLimit, Window = TimeSpan.FromSeconds(studentQuestionsWindowSeconds), QueueLimit = 0 }));
});
builder.Services.AddCors(options => options.AddPolicy("WebClient", policy =>
{
    var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
    if (allowedOrigins.Length == 0)
    {
        policy.SetIsOriginAllowed(_ => false);
        return;
    }

    policy.WithOrigins(allowedOrigins)
        .AllowAnyHeader()
        .AllowAnyMethod()
        .AllowCredentials();
}));
if (!initialAdminSeedCommand.Requested && !simulationPreviewEnabled)
{
    builder.Services
        .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
        .AddJwtBearer(options =>
        {
            options.MapInboundClaims = false;
            options.TokenValidationParameters = new JwtTokenSettings(builder.Configuration)
                .CreateValidationParameters();
            options.Events = new JwtBearerEvents
            {
                OnMessageReceived = context =>
                {
                    if ((context.Request.Path.StartsWithSegments(FleetSyncExtensions.FleetSyncHubPath) ||
                         context.Request.Path.StartsWithSegments(RepresentativeToursHub.Path) ||
                         context.Request.Path.StartsWithSegments(TechnicalStaffHub.Path)) &&
                        context.Request.Query.TryGetValue("access_token", out var accessToken))
                        context.Token = accessToken;
                    return Task.CompletedTask;
                }
            };
        });
    builder.Services.AddAuthorization();
}

await using var app = builder.Build();

if (initialAdminSeedCommand.Requested)
{
    var username = RequireInitialAdminSeedSetting(builder.Configuration["InitialAdminSeed:Username"], "InitialAdminSeed:Username");
    var password = RequireInitialAdminSeedSetting(builder.Configuration["InitialAdminSeed:Password"], "InitialAdminSeed:Password");
    var fullName = RequireInitialAdminSeedSetting(builder.Configuration["InitialAdminSeed:FullName"], "InitialAdminSeed:FullName");

    try
    {
        await using var scope = app.Services.CreateAsyncScope();
        var result = await scope.ServiceProvider
            .GetRequiredService<InitialAdminSeeder>()
            .SeedAsync(username, password, fullName);

        Console.WriteLine(result == InitialAdminSeedResult.Created
            ? "Initial Admin seeded."
            : "Initial Admin already exists; skipped.");
    }
    catch (InitialAdminSeedConflictException exception)
    {
        Console.Error.WriteLine($"Initial Admin seed conflict: {exception.Message}");
        Environment.ExitCode = 1;
    }

    return;
}

// Development serves API documentation by default; elsewhere it is opt-in and
// requires its own Basic credential (backend/docs/api-documentation.md).
var apiDocumentation = ApiDocumentationSettings.Load(app.Configuration, app.Environment);

app.UseExceptionHandler();
app.UseApiDocumentation(apiDocumentation);

// The local Gazebo preview uses HTTP; other API runs redirect to HTTPS.
if (!simulationPreviewEnabled)
    app.UseHttpsRedirection();

app.UseCors("WebClient");
app.UseRateLimiter();
if (!simulationPreviewEnabled)
{
    app.UseAuthentication();
    app.UseAuthorization();
}

// Applies preview-only loopback/origin checks and maps its Hub when enabled.
app.UseSimulationPreview(simulationPreviewEnabled);
if (simulationPreviewEnabled)
{
    app.Use(async (context, next) =>
    {
        if (context.Request.Path.StartsWithSegments("/api/fleet") ||
            context.Request.Path.StartsWithSegments(FleetSyncExtensions.FleetSyncHubPath))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }
        await next();
    });
}

if (!simulationPreviewEnabled)
{
    app.MapGet("/health/live", () => Results.NoContent())
        .AllowAnonymous();
    app.MapGet("/health/ready", async (ApplicationDbContext db, CancellationToken cancellationToken) =>
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(3));
        try
        {
            return await db.Database.CanConnectAsync(timeout.Token)
                ? Results.Ok(new { status = "ready" })
                : Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
        catch (Exception)
        {
            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
    }).AllowAnonymous();
}

app.MapControllers();
if (!simulationPreviewEnabled)
    app.MapFleetOperations();

app.Run();

static string RequireInitialAdminSeedSetting(string? value, string key)
{
    if (string.IsNullOrWhiteSpace(value))
        throw new InvalidOperationException($"Required initial-admin seed setting '{key}' is missing or blank.");

    return value;
}
