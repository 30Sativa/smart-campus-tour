using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>The four on-site confirmations of the Start request body; a missing value is not a confirmation.</summary>
public sealed record TourStartConfirmation(bool? RobotPlaced, bool? AreaClear, bool? AttendantPresent, bool? PreviewChecked);
