using SmartCampus.Application.Features.Invitations;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0088: the Representative's own resends of one invitation, in a rolling 24-hour window.</summary>
public sealed class InvitationResendLimitTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 7, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Counted_KeepsOnlyTheLast24Hours_Sorted()
    {
        var counted = InvitationResendRequests.Counted(
            [Now.AddHours(-1), Now.AddHours(-25), Now.AddHours(-24), Now.AddMinutes(-5)], Now);
        Assert.Equal([Now.AddHours(-1), Now.AddMinutes(-5)], counted);
    }

    [Fact]
    public void Left_AndResetAt_FollowTheOldestCountedResend()
    {
        IReadOnlyList<DateTimeOffset> two = [Now.AddHours(-3), Now.AddHours(-1)];
        Assert.Equal(1, InvitationResendRequests.Left(two));
        Assert.Null(InvitationResendRequests.ResetAt(two));

        var three = InvitationResendRequests.Counted([Now.AddHours(-1), Now.AddHours(-20), Now.AddHours(-3)], Now);
        Assert.Equal(0, InvitationResendRequests.Left(three));
        // One resend frees up when the oldest of the three leaves the window.
        Assert.Equal(Now.AddHours(4), InvitationResendRequests.ResetAt(three));

        var four = InvitationResendRequests.Counted([Now.AddHours(-1), Now.AddHours(-20), Now.AddHours(-3), Now.AddHours(-2)], Now);
        Assert.Equal(0, InvitationResendRequests.Left(four));
        // Even past the limit (two concurrent resends), the reset is when only two remain counted.
        Assert.Equal(Now.AddHours(21), InvitationResendRequests.ResetAt(four));
    }
}
