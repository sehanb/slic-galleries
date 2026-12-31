using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Api.Helpers;

/* Public (anonymous, published-only) JSON responses: Cache-Control "public, no-cache" + an ETag made of the public content
   generation and the request URL. The browser keeps the response and asks again with If-None-Match; while nothing public has
   changed the answer is 304 without running the action or touching the database. A publish / unpublish / approval /
   removal / content change moves the generation (after its commit), so the next request gets the new content — nothing
   stale is served for longer than one request. Never applied to authenticated or employee / admin responses. */
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class PublicCacheAttribute : Attribute, IAsyncResourceFilter
{
    public async Task OnResourceExecutionAsync(ResourceExecutingContext ctx, ResourceExecutionDelegate next)
    {
        var req = ctx.HttpContext.Request;
        if (!HttpMethods.IsGet(req.Method)) { await next(); return; }
        var pub = ctx.HttpContext.RequestServices.GetRequiredService<PublicService>();
        var url = req.Path.Value + req.QueryString.Value;
        uint h = 2166136261; unchecked { foreach (var c in url) { h ^= c; h *= 16777619; } }
        var etag = $"W/\"p{pub.Generation}-{h:x8}\"";
        var res = ctx.HttpContext.Response;
        if (req.Headers.IfNoneMatch.Any(v => v == etag))
        {
            res.Headers.ETag = etag; res.Headers.CacheControl = "public, no-cache";
            ctx.Result = new StatusCodeResult(StatusCodes.Status304NotModified);
            return;
        }
        res.OnStarting(() =>
        {
            if (res.StatusCode == 200) { res.Headers.ETag = etag; res.Headers.CacheControl = "public, no-cache"; }
            return Task.CompletedTask;
        });
        await next();
    }
}
