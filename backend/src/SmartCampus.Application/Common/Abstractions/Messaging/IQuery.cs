using MediatR;

namespace SmartCampus.Application.Common.Abstractions.Messaging;

public interface IQuery<out TResponse> : IRequest<TResponse>
{
}
