using SmartCampus.Api.ApiDocumentation;
using SmartCampus.Api.Composition;
using SmartCampus.Api.ExceptionHandling;
using SmartCampus.Api.Hubs;
using SmartCampus.Application;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Infrastructure;

var (cliPlan, builder) = await CliStartupRunner.ParseAndPrepareAsync(args);
if (cliPlan.ExitImmediately || builder is null)
{
    Environment.ExitCode = cliPlan.ExitCode;
    return;
}

var simulationPreviewEnabled = builder.Environment.IsDevelopment() &&
    builder.Configuration.GetValue<bool>("SimulationPreview:Enabled");
var isNormalHttpHost = !cliPlan.InitialAdminSeedRequested && !simulationPreviewEnabled;

// 1. Register Application and Infrastructure layers
builder.Services.AddApplication();
if (cliPlan.InitialAdminSeedRequested || !simulationPreviewEnabled)
{
    builder.Services.AddInfrastructure(builder.Configuration);
    builder.Services.AddApiHttpIntegrationsAndWorkers(builder.Configuration, includeWorkersAndEmail: isNormalHttpHost);
}
else
{
    builder.Services.AddSingleton<IDatabaseErrorClassifier, NoDatabaseErrorClassifier>();
}

// 2. Register realtime hubs (SignalR registered once in AddSimulationPreview)
builder.Services.AddSimulationPreview();
builder.Host.UseSimulationPreviewServiceValidation(simulationPreviewEnabled);
if (!simulationPreviewEnabled)
    builder.Services.AddFleetSync();

// 3. Register HTTP pipeline services
builder.Services.AddControllers().UseBaseResponseForInvalidModelState();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();
builder.Services.AddApiDocumentation(simulationPreviewEnabled);
builder.Services.AddApiRateLimiting(builder.Configuration);
builder.Services.AddApiCors(builder.Configuration);
if (isNormalHttpHost)
    builder.Services.AddApiJwtAuthentication(builder.Configuration);

await using var app = builder.Build();

if (cliPlan.InitialAdminSeedRequested)
{
    Environment.ExitCode = await CliStartupRunner.RunInitialAdminSeedAsync(app, builder.Configuration);
    return;
}

// 4. Configure HTTP middleware pipeline
var apiDocumentation = ApiDocumentationSettings.Load(app.Configuration, app.Environment);
app.UseExceptionHandler();
app.UseApiDocumentation(apiDocumentation);

if (!simulationPreviewEnabled)
    app.UseHttpsRedirection();

app.UseCors(ApiSecurityExtensions.WebClientCorsPolicy);
app.UseRateLimiter();
if (!simulationPreviewEnabled)
{
    app.UseAuthentication();
    app.UseAuthorization();
}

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
else
{
    app.MapHealthEndpoints();
}

app.MapControllers();
if (!simulationPreviewEnabled)
    app.MapFleetOperations();

app.Run();
