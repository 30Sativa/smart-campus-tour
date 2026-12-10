using System.Globalization;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>The fixed shifts and the recommended Tour length (docs/lich-tour-theo-ca.md §3, §4, §7).</summary>
public sealed class TourScheduleSettings
{
    public const int DefaultRecommendedMaxMinutes = 60;
    /// <summary>BR-26: 20 until NFR-CAP-01 passes, and the 40 of CK_Tours_Capacity is the ceiling either way (ADR-0048).</summary>
    public const int DefaultMaxCapacity = 20;
    /// <summary>How long a quick Tour waits to be started when Tours:ShortNoticeMinLeadMinutes is not set (ADR-0053).</summary>
    public const int DefaultShortNoticeMinLeadMinutes = 30;
    /// <summary>The robot's average travel speed for estimating a route's length when Tours:EstimatedSpeedMetersPerSecond is not set.</summary>
    public const double DefaultEstimatedSpeedMetersPerSecond = 0.25;
    public const int CapacityCeiling = 40;
    // 15 minutes to prepare, 15 to finish and at least one minute of Tour.
    private static readonly TimeSpan MinShiftLength = TimeSpan.FromMinutes(31);

    public IReadOnlyList<TourShift> Shifts { get; }
    public int RecommendedMaxMinutes { get; }
    public int RecommendedMaxSeconds => RecommendedMaxMinutes * 60;
    public int MaxCapacity { get; }
    /// <summary>The longest Tour any shift can hold; a route needing more fits no shift.</summary>
    public int LongestShiftMaxSeconds => Shifts.Max(TourSchedule.MaxDurationSeconds);
    /// <summary>
    /// How long a quick (short-notice) Tour waits to be started: its latest Start is this long after creation (ADR-0053).
    /// Quick Tours are always available; the key keeps its ADR-0050 name, Tours:ShortNoticeMinLeadMinutes.
    /// </summary>
    public TimeSpan ShortNoticeMinLead { get; }
    /// <summary>Average travel speed used by <see cref="TourSchedule.EstimatedDurationSeconds"/> (Tours:EstimatedSpeedMetersPerSecond).</summary>
    public double EstimatedSpeedMetersPerSecond { get; }
    public int OperatorDisconnectEndEarlyMinutes { get; }

    public TourScheduleSettings(IEnumerable<TourShiftOption>? shifts, int? recommendedMaxMinutes, int? maxCapacity = null,
        int? shortNoticeMinLeadMinutes = null, double? estimatedSpeedMetersPerSecond = null, int operatorDisconnectEndEarlyMinutes = 5)
    {
        if (operatorDisconnectEndEarlyMinutes <= 0)
            throw new InvalidOperationException("Tours:OperatorDisconnectEndEarlyMinutes must be greater than 0.");
        OperatorDisconnectEndEarlyMinutes = operatorDisconnectEndEarlyMinutes;
        EstimatedSpeedMetersPerSecond = estimatedSpeedMetersPerSecond ?? DefaultEstimatedSpeedMetersPerSecond;
        if (!(EstimatedSpeedMetersPerSecond > 0) || double.IsInfinity(EstimatedSpeedMetersPerSecond))
            throw new InvalidOperationException("Tours:EstimatedSpeedMetersPerSecond must be greater than 0.");
        var minutes = shortNoticeMinLeadMinutes ?? DefaultShortNoticeMinLeadMinutes;
        if (minutes <= 0 || TimeSpan.FromMinutes(minutes) >= TourSchedule.LeadTime)
            throw new InvalidOperationException("Tours:ShortNoticeMinLeadMinutes must be greater than 0 and shorter than the standard lead time.");
        ShortNoticeMinLead = TimeSpan.FromMinutes(minutes);
        MaxCapacity = maxCapacity ?? DefaultMaxCapacity;
        if (MaxCapacity is < 1 or > CapacityCeiling) throw new InvalidOperationException("Tours:MaxCapacity must be between 1 and 40.");
        var parsed = (shifts ?? []).Select(Parse).OrderBy(shift => shift.Start).ToArray();
        if (parsed.Length == 0) throw new InvalidOperationException("Tours:Shifts must list at least one shift.");
        if (parsed.Select(shift => shift.Code).Distinct(StringComparer.Ordinal).Count() != parsed.Length)
            throw new InvalidOperationException("Tours:Shifts has a duplicated Code.");
        foreach (var shift in parsed)
        {
            if (shift.Start >= shift.End) throw new InvalidOperationException($"Tours:Shifts {shift.Code} must start before it ends.");
            if (shift.End - shift.Start < MinShiftLength) throw new InvalidOperationException($"Tours:Shifts {shift.Code} must last at least 31 minutes.");
        }
        for (var index = 1; index < parsed.Length; index++)
            if (parsed[index].Start < parsed[index - 1].End)
                throw new InvalidOperationException($"Tours:Shifts {parsed[index - 1].Code} and {parsed[index].Code} overlap.");
        Shifts = parsed;
        RecommendedMaxMinutes = recommendedMaxMinutes ?? DefaultRecommendedMaxMinutes;
        if (RecommendedMaxMinutes <= 0) throw new InvalidOperationException("Tours:RecommendedMaxMinutes must be greater than 0.");
    }

    private static TourShift Parse(TourShiftOption option)
    {
        if (string.IsNullOrWhiteSpace(option.Code)) throw new InvalidOperationException("Tours:Shifts needs a Code for every shift.");
        if (string.IsNullOrWhiteSpace(option.Name)) throw new InvalidOperationException($"Tours:Shifts {option.Code} needs a Name.");
        return new(option.Code.Trim(), option.Name.Trim(), Time(option.Code, "Start", option.Start), Time(option.Code, "End", option.End));
    }

    private static TimeOnly Time(string code, string key, string? value) =>
        TimeOnly.TryParseExact(value, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time) ? time
            : throw new InvalidOperationException($"Tours:Shifts {code} has an invalid {key} '{value}'; use HH:mm.");
}
