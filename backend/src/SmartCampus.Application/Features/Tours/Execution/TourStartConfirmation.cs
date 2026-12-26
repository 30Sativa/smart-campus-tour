namespace SmartCampus.Application.Features.Tours.Execution;

/// <summary>The four on-site confirmations of the Start request body; a missing value is not a confirmation.</summary>
public sealed record TourStartConfirmation(bool? RobotPlaced, bool? AreaClear, bool? AttendantPresent, bool? PreviewChecked);
