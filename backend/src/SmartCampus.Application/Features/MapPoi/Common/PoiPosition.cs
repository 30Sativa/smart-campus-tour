using System.Globalization;
using System.Security.Cryptography;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>The current position of a POI on one map version (ADR-0084).</summary>
public sealed record PoiPosition(Guid ProposalId, string Name, decimal X, decimal Y);
