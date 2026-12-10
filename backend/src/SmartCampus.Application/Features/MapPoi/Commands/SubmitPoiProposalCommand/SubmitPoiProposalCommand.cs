using SmartCampus.Application.Common.Models;
using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record SubmitPoiProposalCommand(Guid ActorUserId, Guid ProposalId, SubmitPoiProposalRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
