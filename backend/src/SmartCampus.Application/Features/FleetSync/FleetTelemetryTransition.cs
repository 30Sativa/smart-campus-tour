using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.FleetSync;

public enum FleetTelemetryTransition
{
    FirstReport,
    NewSequence,
    Duplicate,
    NewStream
}
