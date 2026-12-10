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

public sealed class ImportPoiFilesCommandValidator : AbstractValidator<ImportPoiFilesCommand>
{
    // The stored note also carries the file name, which may be 255 characters, in a 2000-character column.
    public const int MaxEvidenceNoteLength = 1700;

    public ImportPoiFilesCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.MapVersionId).NotEmpty();
        RuleFor(command => command.Request.RobotCode).NotEmpty().MaximumLength(100);
        RuleFor(command => command.Request.EvidenceNote).Must(note => !string.IsNullOrWhiteSpace(note))
            .WithMessage("Cần nhập ghi chú bằng chứng.").MaximumLength(MaxEvidenceNoteLength);
    }
}
