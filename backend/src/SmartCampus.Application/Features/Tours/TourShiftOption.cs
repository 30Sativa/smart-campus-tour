using System.Globalization;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>One configured shift as read from `Tours:Shifts`; times are HH:mm, local to the campus.</summary>
public sealed class TourShiftOption
{
    public string? Code { get; set; }
    public string? Name { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
}
