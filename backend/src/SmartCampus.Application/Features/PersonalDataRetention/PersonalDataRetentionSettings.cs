namespace SmartCampus.Application.Features.PersonalDataRetention;

/// <summary>ADR-0077: Tours:PersonalDataRetentionDays, how long after a Tour ends its viewer personal data is kept.</summary>
public sealed class PersonalDataRetentionSettings
{
    public const int DefaultRetentionDays = 30;
    public const int MaxRetentionDays = 3650;

    public PersonalDataRetentionSettings(int? retentionDays)
    {
        RetentionDays = retentionDays ?? DefaultRetentionDays;
        if (RetentionDays is < 1 or > MaxRetentionDays)
            throw new InvalidOperationException($"Tours:PersonalDataRetentionDays must be between 1 and {MaxRetentionDays}.");
    }

    public int RetentionDays { get; }
}
