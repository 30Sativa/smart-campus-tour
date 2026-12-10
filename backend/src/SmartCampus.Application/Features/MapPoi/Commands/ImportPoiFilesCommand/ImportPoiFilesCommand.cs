using SmartCampus.Application.Common.Models;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ImportPoiFilesCommand(Guid ActorUserId, ImportPoiFilesRequest Request)
    : IPoiMutationCommand<PoiImportResult>, SmartCampus.Application.Features.StaffNotifications.IStaffNoticeCommand, IPoiQueueCommand;
