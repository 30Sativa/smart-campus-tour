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
/// When a Viewer may ask (docs/architecture.md §7.1): while the Tour is RUNNING, and in the waiting room from
/// <see cref="WaitingRoomLead"/> before the scheduled start of a SCHEDULED or READY Tour, so the group can ask about the
/// school while it waits. Earlier the waiting room only counts down; an ended or cancelled Tour never answers.
/// </summary>
public static class StudentQuestionWindow
{
    public static readonly TimeSpan WaitingRoomLead = TimeSpan.FromMinutes(15);
    public const string OpensLaterCode = "AI_OPENS_LATER";
    public const string NotRunningCode = "TOUR_NOT_RUNNING";

    public static bool InWaitingRoom(string tourState) => tourState is "SCHEDULED" or "READY";

    public static bool IsOpen(StudentQuestionAccess access, DateTimeOffset now) =>
        access.TourState == "RUNNING" ||
        InWaitingRoom(access.TourState) && access.ScheduledStartAt is { } start && now >= start - WaitingRoomLead;
}
