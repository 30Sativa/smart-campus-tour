using System.IO.Compression;
using System.Security.Cryptography;
using FluentValidation;
using FluentValidation.Results;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record MapPackageMetadata(
    string ImageFileName,
    int ImageWidth,
    int ImageHeight,
    decimal Resolution,
    decimal OriginX,
    decimal OriginY,
    decimal OriginYaw,
    bool Negate,
    decimal OccupiedThreshold,
    decimal FreeThreshold,
    string FrameId);
