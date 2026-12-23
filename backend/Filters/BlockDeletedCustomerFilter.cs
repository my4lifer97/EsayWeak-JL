using System.Security.Claims;
using BarberSaas.Api.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Filters;

// A customer JWT stays valid after the customer deletes their account (CustomerAccountController),
// on this device or another. Every CustomerOnly action re-checks that the account still exists
// (one primary-key lookup) and answers 401, which customerApi.ts turns into a sign-out.
// ActivityLogFilter separately skips logging for such a token.
public class BlockDeletedCustomerFilter(AppDbContext db) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var isCustomerOnly = context.ActionDescriptor.EndpointMetadata
            .Any(m => m is AuthorizeAttribute { Policy: "CustomerOnly" });
        var accountId = context.HttpContext.User.FindFirstValue(ClaimTypes.NameIdentifier);

        if (isCustomerOnly && accountId is not null && !await db.CustomerAccounts.AnyAsync(a => a.Id == accountId))
        {
            context.Result = new UnauthorizedObjectResult(new { error = "Please sign in again." });
            return;
        }

        await next();
    }
}
