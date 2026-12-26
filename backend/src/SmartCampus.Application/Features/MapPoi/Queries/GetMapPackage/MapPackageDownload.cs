namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;

public sealed record MapPackageDownload(string FileName, byte[] Bytes, string Sha256);
