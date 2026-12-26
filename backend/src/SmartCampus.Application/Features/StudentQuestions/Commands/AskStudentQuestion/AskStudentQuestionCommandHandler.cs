using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Assistant;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.StudentQuestions.Models;
using SmartCampus.Application.Features.TourEngagement.Models;

namespace SmartCampus.Application.Features.StudentQuestions.Commands.AskStudentQuestion;

public sealed class AskStudentQuestionCommandHandler(IStudentAccessRepository repository, IInvitationCodeService codes,
    InvitationSettings settings, IAiAssistantClient assistant, StudentQuestionGate gate, TimeProvider clock,
    IStudentTourViewReader tour, IStudentQuestionEventRecorder questions, ILogger<AskStudentQuestionCommandHandler> logger)
    : IRequestHandler<AskStudentQuestionCommand, StudentAnswer>
{
    private static UnauthorizedException Invalid() =>
        new("Mã truy cập hoặc phiên không hợp lệ, đã hết hạn hoặc bị thu hồi.");

    public async Task<StudentAnswer> Handle(AskStudentQuestionCommand command, CancellationToken ct)
    {
        if (!settings.Enabled || string.IsNullOrEmpty(command.SessionToken)) throw Invalid();
        var tokenHash = codes.Hash("browser-session:" + command.SessionToken);
        var access = await CheckAsync(command.TourId, tokenHash, ct);
        var text = StudentQuestionText.Normalize(command.Text);
        var earlier = gate.Enter(access.SessionId, command.QuestionId, text);
        if (earlier is not null) return earlier;
        try
        {
            // POI snapshot from the Tour's progress columns: the current stop while the robot is at it, otherwise
            // null and the assistant answers from general campus content (§7.1).
            var poi = await tour.FindCurrentPoiAsync(command.TourId, ct);
            // Only turns this backend answered for the session reach the assistant; invented history is dropped.
            var turns = gate.VerifiedTurns(access.SessionId, command.RecentTurns)
                .Select(t => new AssistantTurn(StudentQuestionText.Normalize(t.Question), StudentQuestionText.Normalize(t.Answer)))
                .ToList();
            var result = await assistant.AnswerAsync(new AssistantQuestion(Guid.NewGuid(), text, turns, poi), ct);
            // Access may have been revoked or the Tour ended while the assistant worked: never return a late answer.
            var current = await CheckAsync(command.TourId, tokenHash, ct);
            var answer = new StudentAnswer(command.QuestionId, result.Answer, result.OutOfScope,
                poi is null ? null : new StudentAnswerPoi(poi.Id, poi.Name), clock.GetUtcNow());
            gate.Remember(access.SessionId, command.QuestionId, text, answer);
            await CountAsync(command.TourId, current, result.OutOfScope, ct);
            return answer;
        }
        finally
        {
            gate.Exit(access.SessionId);
        }
    }

    /// <summary>
    /// ADR-0071: one counted question for the engagement report, never its text. A repeat of a question id is not counted
    /// again (it returns above), and a failure to count never costs the Student the answer.
    /// </summary>
    private async Task CountAsync(Guid tourId, StudentQuestionAccess access, bool outOfScope, CancellationToken ct)
    {
        var phase = StudentQuestionWindow.InWaitingRoom(access.TourState) ? TourEngagementEvents.PhaseWaitingRoom : TourEngagementEvents.PhaseTour;
        try
        {
            await questions.RecordAsync(tourId, phase, access.RowType, outOfScope, ct);
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            logger.LogWarning(error, "Could not count a Student question for Tour {TourId}.", tourId);
        }
    }

    private async Task<StudentQuestionAccess> CheckAsync(Guid tourId, byte[] tokenHash, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var access = await repository.FindQuestionAccessAsync(tourId, tokenHash, now, ct) ?? throw Invalid();
        if (StudentQuestionWindow.IsOpen(access, now)) return access;
        if (StudentQuestionWindow.InWaitingRoom(access.TourState))
            throw new ConflictException(
                $"Trợ lý AI mở từ {StudentQuestionWindow.WaitingRoomLead.TotalMinutes:0} phút trước giờ bắt đầu buổi tham quan.",
                StudentQuestionWindow.OpensLaterCode);
        throw new ConflictException("Trợ lý AI chỉ dùng được khi buổi tham quan đang diễn ra.", StudentQuestionWindow.NotRunningCode);
    }
}
