using System.Text;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Assistant;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourEngagement;

namespace SmartCampus.Application.Features.StudentQuestions;

/// <summary>
/// Private Student question (docs/architecture.md §7.1). Read-only: no transaction or Tour lock is held
/// while the assistant works, and access is checked again before the answer is returned.
/// </summary>
public sealed record AskStudentQuestionCommand(Guid TourId, string? SessionToken, Guid QuestionId, string Text,
    IReadOnlyList<StudentQuestionTurn> RecentTurns) : IRequest<StudentAnswer>;
