using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.PersonalDataRetention.Commands.ErasePersonalData;

/// <summary>Ended Tours past Tours:PersonalDataRetentionDays whose viewer data is not erased yet, at most 50 per run.</summary>
public sealed record ListToursDueForPersonalDataErasureQuery : IQuery<IReadOnlyList<Guid>>;
