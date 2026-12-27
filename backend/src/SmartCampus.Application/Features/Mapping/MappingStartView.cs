namespace SmartCampus.Application.Features.Mapping;

/// <summary>The robot list's answer to "may a scan start here now?"; <see cref="ReasonCode"/> is null when allowed.</summary>
public sealed record MappingStartView(bool Allowed, string? ReasonCode)
{
    public static MappingStartView From(MappingStartBlock? block) => new(block is null, block?.Code);
}
