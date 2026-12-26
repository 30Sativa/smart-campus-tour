using MediatR;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Application.Features.Routes.Queries.GetRouteLegEvidence;

/// <summary>
/// ADR-0098: for each leg of the revision (S → p1 … pn → S), how often a real robot drove it on the same map version, in a
/// route test run or a Tour, and how often it arrived within the threshold. Read only; it never blocks anything.
/// </summary>
public sealed record GetRouteLegEvidenceQuery(Guid RouteRevisionId) : IRequest<RouteLegEvidenceView>;
