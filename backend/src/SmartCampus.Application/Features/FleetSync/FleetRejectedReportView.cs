using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetSync;

/// <summary>A refused report the robot list shows, with the sentence telling Technical Staff what to change.</summary>
public sealed record FleetRejectedReportView(string MapKey, string FrameId, DateTimeOffset At, string Message);
