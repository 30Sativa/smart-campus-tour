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

public sealed record StudentAnswer(Guid QuestionId, string Answer, bool OutOfScope, StudentAnswerPoi? Poi,
    DateTimeOffset AnsweredAt);
