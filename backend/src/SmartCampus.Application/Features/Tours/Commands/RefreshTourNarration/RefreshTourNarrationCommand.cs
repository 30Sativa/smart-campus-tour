using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.RefreshTourNarration;

/// <summary>
/// ADR-0067. A route command, not a Tour one: it may save and submit a route revision, which needs the route
/// transaction (serializable). It still lives under Tours.Commands, so the Tour pages are told after commit.
/// </summary>
public sealed record RefreshTourNarrationCommand(Guid Id, Guid Actor, RefreshTourNarrationRequest Request)
    : IRouteMutationCommand<TourNarrationRefreshResult>;
