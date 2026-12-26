namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>
/// Participation of one invitation type: <see cref="AcceptedRows"/> invited, <see cref="JoinedRows"/> opened the Tour at least
/// once, <see cref="VotedRows"/> voted at least once, <see cref="Questions"/> questions from that type.
/// A SHARED_VIEWING row represents one shared projector room, never a count of individual students.
/// </summary>
public sealed record AudienceSegmentView(string RowType, int AcceptedRows, int JoinedRows, int VotedRows, int Questions);
