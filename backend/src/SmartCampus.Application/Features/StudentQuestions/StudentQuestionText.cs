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

public static class StudentQuestionText
{
    public const int MaxQuestionLength = 500;
    public const int MaxAnswerLength = 1200;
    public const int MaxRecentTurns = 3;

    public static string Normalize(string? text) => (text ?? "").Normalize(NormalizationForm.FormC).Trim();
}
