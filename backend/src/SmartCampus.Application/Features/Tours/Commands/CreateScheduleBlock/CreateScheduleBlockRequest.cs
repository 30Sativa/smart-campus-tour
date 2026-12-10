using System.Globalization;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.CreateScheduleBlock;

/// <summary><paramref name="ShiftCode"/> null closes the whole day.</summary>
public sealed record CreateScheduleBlockRequest(Guid RequestId, DateOnly Date, string? ShiftCode, string Reason);
