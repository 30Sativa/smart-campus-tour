namespace SmartCampus.Application.Features.Tours.Scheduling;

/// <summary>One configured shift as read from `Tours:Shifts`; times are HH:mm, local to the campus.</summary>
public sealed class TourShiftOption
{
    public string? Code { get; set; }
    public string? Name { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
}
