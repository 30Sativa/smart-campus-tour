using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Queries.ListTourRobots;

/// <summary>
/// The quick Tour create would make at this moment (B12), by the rule create applies: <see cref="StartBy"/> is its published
/// time, the robot is held from <see cref="HoldStartsAt"/> to <see cref="HoldEndsAt"/>. <see cref="AutoCancelAt"/> is when the
/// system would cancel it unstarted and free the robot (TourAutoCancel.HoldEndsAt, as tour.autoCancelAt). A preview; create decides again.
/// </summary>
public sealed record QuickTourPreview(int ExpectedDurationSeconds, DateTimeOffset StartBy, DateTimeOffset HoldStartsAt, DateTimeOffset HoldEndsAt,
    DateTimeOffset AutoCancelAt);
