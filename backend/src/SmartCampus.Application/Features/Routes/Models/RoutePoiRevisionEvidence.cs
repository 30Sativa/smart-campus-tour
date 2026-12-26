using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RoutePoiRevisionEvidence(PoiProposalRevision Revision, PoiVerificationRecord Verification);
