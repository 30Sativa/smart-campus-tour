namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>ADR-0099: the stored package of the map version the Tour's route revision runs on.</summary>
public interface IStudentTourMapReader
{
    /// <summary>Null for a legacy Tour without a route revision or for a Tour that does not exist.</summary>
    Task<StudentTourMapPackage?> FindMapPackageAsync(Guid tourId, CancellationToken ct);
}

/// <summary>The validated two-file ZIP (ROS YAML and PGM), the PGM's name inside it and the package SHA-256.</summary>
public sealed record StudentTourMapPackage(byte[] PackageBytes, string ImageFileName, byte[] PackageSha256);
