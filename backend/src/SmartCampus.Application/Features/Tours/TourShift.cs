using System.Globalization;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>A shift is the robot hold; the Tour starts 15 minutes after it opens (docs/lich-tour-theo-ca.md §3).</summary>
public sealed record TourShift(string Code, string Name, TimeOnly Start, TimeOnly End);
