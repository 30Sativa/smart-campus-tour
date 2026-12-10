using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// ADR-0085: the next code is <c>amr_</c> + (highest number among codes like <c>amr_01</c>, <c>amr-04</c>, <c>AMR.7</c>) + 1,
/// at least two digits. Every existing row counts, retired ones too, so a number is never handed out twice.
/// </summary>
public static partial class RobotCodeAllocator
{
    public const string Prefix = "amr_";

    public static string Next(IEnumerable<string> existingCodes)
    {
        long highest = 0;
        foreach (var code in existingCodes)
        {
            var match = AmrCode().Match(code ?? string.Empty);
            if (match.Success && long.TryParse(match.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var number))
                highest = Math.Max(highest, number);
        }
        return Prefix + (highest + 1).ToString("D2", CultureInfo.InvariantCulture);
    }

    [GeneratedRegex(@"^amr[_\-.]?(\d+)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex AmrCode();
}
