using LeaseBook.SharedKernel.Endpoints;
using LeaseBook.Web.Observability;
using LeaseBook.Web.Reporting;
using Microsoft.AspNetCore.Diagnostics;

namespace LeaseBook.Web.Endpoints;

internal sealed class DocumentExceptionHandler(ILogger<DocumentExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken ct)
    {
        if (exception is not UnsupportedPdfTextException unsupported)
        {
            return false;
        }

        const string code = "pdf_text_unsupported";
        const int status = StatusCodes.Status422UnprocessableEntity;
        logger.LogWarning(LogEvents.DomainRejection,
            "Document rejection {Code} mapped to {Status}. CorrelationId={CorrelationId}",
            code, status, ProblemResults.CorrelationId(context));
        await ProblemResults.Problem(context, code, unsupported.Message, status).ExecuteAsync(context);
        return true;
    }
}
