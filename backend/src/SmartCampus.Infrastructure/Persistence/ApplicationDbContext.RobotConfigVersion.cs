using Microsoft.EntityFrameworkCore;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence;

/// <summary>
/// Handwritten mapping that survives re-scaffolding (ADR-0104). Telemetry rewrites a robot row every few seconds, so its
/// SQL rowversion is not a write condition: robot configuration writes compare <see cref="Robot.ConfigVersion"/>
/// explicitly, and telemetry writes carry no version check. The scaffold maps every ROWVERSION as a concurrency token;
/// this turns that off for Robots only.
/// </summary>
public partial class ApplicationDbContext
{
    partial void OnModelCreatingPartial(ModelBuilder modelBuilder) =>
        modelBuilder.Entity<Robot>().Property(robot => robot.RowVersion).IsConcurrencyToken(false);
}
