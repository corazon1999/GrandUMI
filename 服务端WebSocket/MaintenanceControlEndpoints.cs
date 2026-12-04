using System.Net.Sockets;
using GrandUMI.Diagnostics;
using GrandUMI.Game;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Connections.Features;
using Microsoft.AspNetCore.Http;

namespace GrandUMI;

internal enum MaintenanceChange { Applied, Conflict, Unavailable, Failed }

internal static class MaintenanceControlEndpoints
{
    private const string Path = "/internal/admin/maintenance";

    internal static void Map(WebApplication app)
    {
        app.MapGet(Path, (HttpContext context) =>
            CheckConnection(context) ?? CurrentState());
        app.MapPost(Path, (HttpContext context, MaintenanceCommand command) =>
        {
            if (CheckConnection(context) is { } denial) return denial;
            if (!GlobalAnnouncementPolicy.IsAuthorized(command.Actor)) return Results.StatusCode(403);
            if (command.Enabled is not { } enabled || command.ExpectedEnabled is not { } expected ||
                enabled == expected || !Guid.TryParse(command.RequestId, out _))
                return Results.BadRequest();
            if (command.NodeId != BuildInfo.NodeId) return Results.Conflict();

            return WebSocketBridge.SetMaintenance(command.Actor!, enabled, command.RequestId, "admin_site", expected)
                switch
                {
                    MaintenanceChange.Applied => CurrentState(),
                    MaintenanceChange.Conflict => Results.Conflict(),
                    MaintenanceChange.Unavailable => Results.StatusCode(503),
                    _ => Results.StatusCode(500),
                };
        });
    }

    private static IResult CurrentState()
    {
        var state = GameRoomManager.GetMaintenanceSnapshot();
        return Results.Ok(new { state.Enabled, state.ActiveRoomCount, state.StartedAt, BuildInfo.NodeId });
    }

    internal static IResult? CheckConnection(HttpContext context)
    {
        if (context.Features.Get<IConnectionSocketFeature>()?.Socket.LocalEndPoint is not UnixDomainSocketEndPoint)
            return Results.NotFound();
        return WebSocketBridge.CanControlMaintenance() ? null : Results.StatusCode(503);
    }

    private sealed record MaintenanceCommand(string? Actor, bool? Enabled, bool? ExpectedEnabled, string? RequestId, string? NodeId);
}
