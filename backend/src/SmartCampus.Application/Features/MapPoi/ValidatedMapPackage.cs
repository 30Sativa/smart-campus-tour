using System.IO.Compression;
using System.Security.Cryptography;
using FluentValidation;
using FluentValidation.Results;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ValidatedMapPackage(MapPackageMetadata Metadata, byte[] Pixels, byte[] Sha256, string YamlFileName);
