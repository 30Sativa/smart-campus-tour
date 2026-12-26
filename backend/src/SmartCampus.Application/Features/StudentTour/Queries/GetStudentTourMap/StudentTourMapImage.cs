namespace SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourMap;

/// <summary>The PGM bytes and the lowercase hex SHA-256 of the map package they came from (the ETag).</summary>
public sealed record StudentTourMapImage(byte[] Pgm, string Sha256);
