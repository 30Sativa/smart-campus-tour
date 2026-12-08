using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.PersonalDataRetention.Commands.ErasePersonalData;

/// <summary>
/// ADR-0077: erases one Tour's viewer personal data in its own transaction, under the Tour root lock every registration
/// writer takes first. Returns the erased row count; 0 when the Tour is not due or was erased already (idempotent).
/// </summary>
public sealed record ErasePersonalDataCommand(Guid TourId) : ITourMutationCommand<int>;
