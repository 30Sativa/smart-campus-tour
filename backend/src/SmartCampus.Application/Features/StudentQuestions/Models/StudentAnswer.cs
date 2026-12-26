namespace SmartCampus.Application.Features.StudentQuestions.Models;

public sealed record StudentAnswer(Guid QuestionId, string Answer, bool OutOfScope, StudentAnswerPoi? Poi,
    DateTimeOffset AnsweredAt);
