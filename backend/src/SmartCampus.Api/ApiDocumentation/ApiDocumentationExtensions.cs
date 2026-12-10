using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.OpenApi;

namespace SmartCampus.Api.ApiDocumentation;

public static class ApiDocumentationExtensions
{
    private const string BearerSchemeName = "Bearer";

    public static IServiceCollection AddApiDocumentation(this IServiceCollection services, bool simulationPreviewEnabled)
    {
        services.AddOpenApi(options =>
        {
            // The preview controller is always mapped but answers 404 unless the preview runs.
            options.ShouldInclude = description => simulationPreviewEnabled ||
                description.RelativePath?.StartsWith("api/simulation", StringComparison.OrdinalIgnoreCase) != true;
            options.AddDocumentTransformer((document, _, _) =>
            {
                document.Components ??= new OpenApiComponents();
                document.Components.SecuritySchemes ??= new Dictionary<string, IOpenApiSecurityScheme>();
                document.Components.SecuritySchemes[BearerSchemeName] = new OpenApiSecurityScheme
                {
                    Type = SecuritySchemeType.Http,
                    Scheme = "bearer",
                    BearerFormat = "JWT",
                    Description = "accessToken returned by POST /api/auth/login."
                };
                return Task.CompletedTask;
            });
            // Describe the user JWT only where the endpoint actually requires it,
            // so Swagger UI sends the token to those operations alone.
            options.AddOperationTransformer((operation, context, _) =>
            {
                var metadata = context.Description.ActionDescriptor.EndpointMetadata;
                var authorize = metadata.OfType<IAuthorizeData>().ToArray();
                if (authorize.Length > 0 && !metadata.OfType<IAllowAnonymous>().Any() &&
                    !authorize.Any(data => !string.IsNullOrEmpty(data.AuthenticationSchemes) &&
                        data.AuthenticationSchemes != JwtBearerDefaults.AuthenticationScheme))
                {
                    operation.Security ??= [];
                    operation.Security.Add(new OpenApiSecurityRequirement
                    {
                        [new OpenApiSecuritySchemeReference(BearerSchemeName, context.Document)] = []
                    });
                }

                if (ApiOperationDocumentation.TryGet(context.Description.ActionDescriptor, context.Description.RelativePath, out var details))
                {
                    operation.Summary = details.Summary;
                    operation.Description = details.Description;
                    operation.Tags = new HashSet<OpenApiTagReference>
                    {
                        new(details.Tag, context.Document)
                    };
                }
                else if (ApiOperationDocumentation.TryGetInfrastructureEndpoint(context.Description.RelativePath, out details))
                {
                    operation.Summary = details.Summary;
                    operation.Description = details.Description;
                    operation.Tags = new HashSet<OpenApiTagReference>
                    {
                        new(details.Tag, context.Document)
                    };
                }
                return Task.CompletedTask;
            });
        });
        return services;
    }

    public static WebApplication UseApiDocumentation(this WebApplication app, ApiDocumentationSettings settings)
    {
        if (!settings.Enabled) return app;

        if (settings.RequiresCredential)
        {
            app.UseWhen(context => ApiDocumentationSettings.IsDocumentationPath(context.Request.Path), branch =>
                branch.Use(async (context, next) =>
                {
                    if (!settings.Accepts(context.Request.Headers.Authorization))
                    {
                        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                        context.Response.Headers.WWWAuthenticate =
                            "Basic realm=\"SmartCampus API documentation\", charset=\"UTF-8\"";
                        return;
                    }
                    await next();
                }));
        }

        app.MapOpenApi();
        app.UseSwaggerUI(options =>
            options.SwaggerEndpoint(ApiDocumentationSettings.DocumentPath, "SmartCampus API v1"));
        return app;
    }
}
