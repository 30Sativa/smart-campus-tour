using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record MapRetirementPendingPoi(Guid ProposalId, string Name, int RevisionNumber);
