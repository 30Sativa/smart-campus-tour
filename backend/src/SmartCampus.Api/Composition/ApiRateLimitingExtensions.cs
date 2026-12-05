using System.Threading.RateLimiting;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;

namespace SmartCampus.Api.Composition;

internal static class ApiRateLimitingExtensions
{
    public static IServiceCollection AddApiRateLimiting(this IServiceCollection services, IConfiguration configuration)
    {
        var (fleetSyncLimit, fleetSyncWindow) = ReadPositiveWindow(configuration, "FleetSync", 600, 60);
        // ADR-0045: head buttons repeat JOG about 5 times a second and the robot polls again after each delivery.
        var (fleetHeadLimit, fleetHeadWindow) = ReadPositiveWindow(configuration, "FleetHead", 1200, 60);
        // Student AI questions per-IP budget (before cookie DB lookup).
        var (studentQuestionsLimit, studentQuestionsWindow) = ReadPositiveWindow(configuration, "StudentQuestions", 300, 60);

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.OnRejected = async (context, ct) => await context.HttpContext.Response.WriteAsJsonAsync(
                new BaseResponse<object>
                {
                    Success = false,
                    Message = "Bạn đã thử quá nhiều lần. Đợi một phút rồi thử lại.",
                    Errors = new { code = "RATE_LIMITED" }
                }, ct);

            AddIpFixedWindowPolicy(options, ApiRateLimitPolicies.InvitationJoin, 60, TimeSpan.FromMinutes(1));
            AddIpFixedWindowPolicy(options, ApiRateLimitPolicies.AccountLogin, 30, TimeSpan.FromMinutes(1));
            AddIpFixedWindowPolicy(options, ApiRateLimitPolicies.FleetSync, fleetSyncLimit, fleetSyncWindow);
            AddIpFixedWindowPolicy(options, ApiRateLimitPolicies.FleetHead, fleetHeadLimit, fleetHeadWindow);
            // ADR-0055: the relay asks once per connection and its reaper once per open session every 5 s, from one host.
            AddIpFixedWindowPolicy(options, ApiRateLimitPolicies.StreamRelay, 1200, TimeSpan.FromMinutes(1));
            AddIpFixedWindowPolicy(options, ApiRateLimitPolicies.StudentQuestions, studentQuestionsLimit, studentQuestionsWindow);
        });

        return services;
    }

    private static (int PermitLimit, TimeSpan Window) ReadPositiveWindow(
        IConfiguration configuration,
        string section,
        int defaultLimit,
        int defaultWindowSeconds)
    {
        var limit = configuration.GetValue<int?>($"{section}:RateLimit:PermitLimit") ?? defaultLimit;
        var windowSeconds = configuration.GetValue<int?>($"{section}:RateLimit:WindowSeconds") ?? defaultWindowSeconds;
        if (limit <= 0 || windowSeconds <= 0)
            throw new InvalidOperationException($"{section} rate-limit permit limit and window must be positive.");
        return (limit, TimeSpan.FromSeconds(windowSeconds));
    }

    private static void AddIpFixedWindowPolicy(
        Microsoft.AspNetCore.RateLimiting.RateLimiterOptions options,
        string policyName,
        int permitLimit,
        TimeSpan window) =>
        options.AddPolicy(policyName, context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = permitLimit,
                Window = window,
                QueueLimit = 0
            }));
}
