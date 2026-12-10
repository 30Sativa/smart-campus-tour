using System.Security.Cryptography;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

internal sealed record PoiImportParsedFile(PoiImportSource Source, byte[] Sha256, PoiCaptureFile? Capture, string? ErrorCode, string? ErrorMessage);
