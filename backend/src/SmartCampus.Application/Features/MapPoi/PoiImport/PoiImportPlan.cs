using System.Security.Cryptography;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

internal sealed record PoiImportPlan(IReadOnlyList<PoiImportPlannedFile> Files, RobotMapReadinessResult RobotReadiness);
