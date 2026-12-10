using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Tours.Queries.GetTourSlots;

namespace SmartCampus.Application.Features.Tours.Queries.GetTourShifts;

/// <summary>
/// The configured shifts of each day and their Admin blocks, for the Staff calendar and the Admin schedule page.
/// <paramref name="IncludeTours"/> adds the Tours occupying each shift and day: the same ones that refuse a block (SHIFT_HAS_TOURS).
/// </summary>
public sealed record GetTourShiftsQuery(DateOnly From, DateOnly To, bool IncludeTours = false) : IQuery<TourShiftsView>;
