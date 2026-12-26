using MediatR;
using SmartCampus.Application.Features.MapPoi.PoiImport.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.PreviewPoiImport;

public sealed record PreviewPoiImportQuery(PreviewPoiImportRequest Request) : IRequest<PoiImportPreview>;
