using System.Text.Json.Serialization;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Api.Common.Responses;

public sealed class PagedResponse<T> : BaseResponse<IReadOnlyCollection<T>>
{
    [JsonPropertyOrder(3)]
    public required PaginationMetadata Pagination { get; init; }
}

public static class PagedResponse
{
    public static PagedResponse<T> Ok<T>(PagedResult<T> page, string message) => new()
    {
        Success = true,
        Message = message,
        Data = page.Items,
        Pagination = new PaginationMetadata(page.Page, page.PageSize, page.TotalItems, page.TotalPages)
    };
}
