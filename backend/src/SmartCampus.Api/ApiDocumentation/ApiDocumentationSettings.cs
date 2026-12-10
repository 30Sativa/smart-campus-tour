using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.OpenApi;

namespace SmartCampus.Api.ApiDocumentation;

// Opt-in OpenAPI document and Swagger UI. Outside Development the pages are
// served only behind a shared Basic credential; business API authentication,
// authorization, CORS and rate limiting are not involved.
// See backend/docs/api-documentation.md.
public sealed class ApiDocumentationSettings
{
    public const string DocumentPath = "/openapi/v1.json";
    private const string UiPath = "/swagger";
    private const string OpenApiPath = "/openapi";
    private const int MinimumPasswordLength = 16;

    private readonly byte[]? usernameHash;
    private readonly byte[]? passwordHash;

    private ApiDocumentationSettings(bool enabled, string? username, string? password)
    {
        Enabled = enabled;
        if (username is not null && password is not null)
        {
            usernameHash = SHA256.HashData(Encoding.UTF8.GetBytes(username));
            passwordHash = SHA256.HashData(Encoding.UTF8.GetBytes(password));
        }
    }

    public bool Enabled { get; }
    public bool RequiresCredential => passwordHash is not null;

    public static ApiDocumentationSettings Load(IConfiguration configuration, IHostEnvironment environment)
    {
        var enabled = configuration.GetValue<bool?>("ApiDocumentation:Enabled") ?? environment.IsDevelopment();
        var username = configuration["ApiDocumentation:Username"];
        var password = configuration["ApiDocumentation:Password"];
        if (string.IsNullOrEmpty(username) && string.IsNullOrEmpty(password))
        {
            if (enabled && !environment.IsDevelopment())
                throw new InvalidOperationException(
                    "ApiDocumentation:Username and ApiDocumentation:Password are required to enable API documentation outside Development.");
            return new ApiDocumentationSettings(enabled, null, null);
        }

        if (string.IsNullOrWhiteSpace(username) || username.Contains(':'))
            throw new InvalidOperationException("ApiDocumentation:Username must be non-blank and must not contain ':'.");
        if (string.IsNullOrEmpty(password) || password.Length < MinimumPasswordLength)
            throw new InvalidOperationException(
                $"ApiDocumentation:Password must contain at least {MinimumPasswordLength} characters.");
        return new ApiDocumentationSettings(enabled, username, password);
    }

    internal static bool IsDocumentationPath(PathString path) =>
        path.StartsWithSegments(UiPath) || path.StartsWithSegments(OpenApiPath);

    internal bool Accepts(string? authorization)
    {
        if (!AuthenticationHeaderValue.TryParse(authorization, out var header) ||
            !string.Equals(header.Scheme, "Basic", StringComparison.OrdinalIgnoreCase) ||
            header.Parameter is null)
            return false;

        string credential;
        try
        {
            credential = Encoding.UTF8.GetString(Convert.FromBase64String(header.Parameter));
        }
        catch (FormatException)
        {
            return false;
        }

        var separator = credential.IndexOf(':');
        if (separator < 0) return false;
        // Compare fixed-length hashes so neither length nor prefix is observable.
        var usernameMatches = CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(credential[..separator])), usernameHash);
        var passwordMatches = CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(credential[(separator + 1)..])), passwordHash);
        return usernameMatches & passwordMatches;
    }
}
