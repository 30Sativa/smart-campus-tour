using SmartCampus.Infrastructure.Integrations.Tours;

namespace SmartCampus.IntegrationTests;

public sealed class InMemoryTourAutoAdvanceStoreTests
{
    [Fact]
    public void AutoAdvanceStore_IsOffByDefault_ClaimsEachVisitOnce_AndKeepsTheBlockedReasonForThatVisitOnly()
    {
        var store = new InMemoryTourAutoAdvanceStore();
        var tour = Guid.NewGuid();
        Assert.False(store.IsEnabled(tour));
        Assert.Empty(store.EnabledTours());

        store.Set(tour, true);
        Assert.True(store.IsEnabled(tour));
        Assert.Equal([tour], store.EnabledTours());

        var visit = Guid.NewGuid();
        Assert.True(store.TryClaim(visit));
        Assert.False(store.TryClaim(visit));
        Assert.True(store.TryClaim(Guid.NewGuid()));

        store.SetBlocked(tour, visit, "robotLocalized");
        Assert.Equal("robotLocalized", store.BlockedReason(tour, visit));
        Assert.Null(store.BlockedReason(tour, Guid.NewGuid()));
        Assert.Null(store.BlockedReason(tour, null));

        store.Set(tour, false);
        Assert.False(store.IsEnabled(tour));
        Assert.Empty(store.EnabledTours());
    }
}
