using Microsoft.AspNetCore.Authentication.JwtBearer;
using SmartCampus.Api.Hubs;
using SmartCampus.Infrastructure.Authentication.Jwt;

namespace SmartCampus.Api.Composition;

internal static class ApiSecurityExtensions
{
    public const string WebClientCorsPolicy = "WebClient";

    public static IServiceCollection AddApiCors(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddCors(options => options.AddPolicy(WebClientCorsPolicy, policy =>
        {
            var allowedOrigins = configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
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

        return services;
    }

    public static IServiceCollection AddApiJwtAuthentication(this IServiceCollection services, IConfiguration configuration)
    {
        var jwtSettings = new JwtTokenSettings(configuration);
        _ = jwtSettings.CreateSigningKey();

        services
            .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options =>
            {
                options.MapInboundClaims = false;
                options.TokenValidationParameters = jwtSettings.CreateValidationParameters();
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

        services.AddAuthorization();
        return services;
    }
}
