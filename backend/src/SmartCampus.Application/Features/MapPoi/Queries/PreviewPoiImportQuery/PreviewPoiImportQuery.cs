using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PreviewPoiImportQuery(PreviewPoiImportRequest Request) : IRequest<PoiImportPreview>;
