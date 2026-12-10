using System.Text.Json;
using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.TechnicalEvidence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RecordPoiVerificationCommand(Guid ActorUserId, Guid ProposalId, int RevisionNumber, VerifyPoiProposalRequest Request)
    : IPoiMutationCommand<PoiVerificationView>, SmartCampus.Application.Features.StaffNotifications.IStaffNoticeCommand, IPoiQueueCommand;
