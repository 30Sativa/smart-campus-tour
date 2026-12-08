using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>The marks as stored: they belong to the one fallback video they were set for.</summary>
public sealed record FallbackVideoMarksData(string VideoUrl, IReadOnlyList<FallbackVideoMark> Marks);
