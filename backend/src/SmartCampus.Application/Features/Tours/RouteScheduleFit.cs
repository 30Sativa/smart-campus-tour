using System.Globalization;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

public static class RouteScheduleFit
{
    public const string Unknown = "UNKNOWN";
    public const string Fits = "FITS";
    public const string OverRecommended = "OVER_RECOMMENDED";
    public const string TooLongForShift = "TOO_LONG_FOR_SHIFT";
}
