namespace SmartCampus.Api.Common.RateLimiting;

public static class StudentQuestionsRateLimit
{
    /// <summary>Per-IP budget of Student questions; configured by <c>StudentQuestions:RateLimit:*</c>.</summary>
    public const string Policy = ApiRateLimitPolicies.StudentQuestions;
}
