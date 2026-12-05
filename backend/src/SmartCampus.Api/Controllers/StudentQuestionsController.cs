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

/// <summary>Private Student Q&amp;A (docs/architecture.md §7.1). Authenticated by the per-Tour Student session cookie.</summary>
[ApiController]
[Route("api/student/tours/{tourId:guid}")]
public sealed class StudentQuestionsController(ISender sender, IConfiguration configuration) : ControllerBase
{
    public sealed record TurnRequest(string Question, string Answer);
    public sealed record AskRequest(Guid QuestionId, string Text, IReadOnlyList<TurnRequest>? RecentTurns);

    [HttpPost("questions")]
    [EnableRateLimiting(StudentQuestionsRateLimit.Policy)]
    public async Task<ActionResult<BaseResponse<StudentAnswer>>> Ask(Guid tourId, AskRequest request, CancellationToken ct)
    {
        StudentSessionCookie.EnsureAllowedOrigin(Request, configuration);
        if (request.RecentTurns?.Any(t => t is null) == true)
            throw new ValidationException([new ValidationFailure("RecentTurns", "Lượt hỏi đáp không được null.")]);
        var turns = (request.RecentTurns ?? []).Select(t => new StudentQuestionTurn(t.Question, t.Answer)).ToList();
        var answer = await sender.Send(new AskStudentQuestionCommand(tourId, Request.Cookies[StudentSessionCookie.Name(tourId)],
            request.QuestionId, request.Text, turns), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(BaseResponse.Ok(answer, "OK"));
    }
}
