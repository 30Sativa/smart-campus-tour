namespace SmartCampus.Application.Common.Abstractions.Tours;

/// <summary>The default when no realtime channel is hosted (tests, tools): nothing is told, screens keep polling.</summary>
public sealed class NoTourChangeNotifier : ITourChangeNotifier
{
    public void TourChanged() { }
}
