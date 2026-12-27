using MediatR;
using SmartCampus.Application.Features.StudentQuestions.Models;

namespace SmartCampus.Application.Features.StudentQuestions.Commands.AskStudentQuestion;

/// <summary>
/// Private Student question (docs/architecture.md §7.1). Read-only: no transaction or Tour lock is held
/// while the assistant works, and access is checked again before the answer is returned.
/// </summary>
public sealed record AskStudentQuestionCommand(Guid TourId, string? SessionToken, Guid QuestionId, string Text,
    IReadOnlyList<StudentQuestionTurn> RecentTurns) : IRequest<StudentAnswer>;
