using FluentValidation;
using FluentValidation.Results;
using MediatR;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.StudentQuestions;

namespace SmartCampus.Api.Controllers;

public static class StudentQuestionsRateLimit
{
    /// <summary>Per-IP budget of Student questions; configured by <c>StudentQuestions:RateLimit:*</c>.</summary>
    public const string Policy = ApiRateLimitPolicies.StudentQuestions;
}
