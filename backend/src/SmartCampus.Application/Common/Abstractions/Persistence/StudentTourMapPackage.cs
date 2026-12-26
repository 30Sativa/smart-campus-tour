namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>The validated two-file ZIP (ROS YAML and PGM), the PGM's name inside it and the package SHA-256.</summary>
public sealed record StudentTourMapPackage(byte[] PackageBytes, string ImageFileName, byte[] PackageSha256);
