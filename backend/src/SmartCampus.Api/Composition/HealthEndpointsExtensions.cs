using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Api.Composition;

internal static class HealthEndpointsExtensions
{
    public static WebApplication MapHealthEndpoints(this WebApplication app)
    {
        app.MapGet("/health/live", () => Results.NoContent())
            .AllowAnonymous();

        app.MapGet("/health/ready", async (IDatabaseHealthChecker dbHealth, CancellationToken cancellationToken) =>
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(3));
            try
            {
                return await dbHealth.CanConnectAsync(timeout.Token)
                    ? Results.Ok(new { status = "ready" })
                    : Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
            }
            catch (Exception)
            {
                return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
            }
        }).AllowAnonymous();

        return app;
    }
}
