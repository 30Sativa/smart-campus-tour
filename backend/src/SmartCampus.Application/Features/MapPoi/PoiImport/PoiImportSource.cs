using System.IO.Compression;
using FluentValidation;
using FluentValidation.Results;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiImportSource(string FileName, byte[] Content, bool TooLarge);
