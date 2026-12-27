namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>Tour event types the engagement report reads or writes (ADR-0071).</summary>
public static class TourEngagementEvents
{
    /// <summary>One answered Student question. DataJson: <c>{"phase","rowType","outOfScope"}</c>; never question text.</summary>
    public const string QuestionAsked = "STUDENT_QUESTION_ASKED";

    public const string PhaseWaitingRoom = "WAITING_ROOM";
    public const string PhaseTour = "TOUR";
}
