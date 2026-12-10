using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours.Commands.RetryTourLeg;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.LockTourStop;

public sealed record TourStopLockRequest(string Reason);
