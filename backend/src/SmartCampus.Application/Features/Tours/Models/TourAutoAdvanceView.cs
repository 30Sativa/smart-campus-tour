using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>The Operator's automatic departure switch; <see cref="BlockedReason"/> says why this visit's attempt did not leave.</summary>
public sealed record TourAutoAdvanceView(bool Enabled, string? BlockedReason);
