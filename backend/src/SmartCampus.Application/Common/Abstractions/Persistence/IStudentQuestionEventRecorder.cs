namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// Counts one answered Student question (ADR-0071). No question or answer text, session, row or person is stored: only the
/// Tour, the visit the robot was at, the phase, the asking row's type (individual or shared room) and whether the
/// assistant judged it out of scope.
/// </summary>
public interface IStudentQuestionEventRecorder
{
    Task RecordAsync(Guid tourId, string phase, string rowType, bool outOfScope, CancellationToken ct);
}
