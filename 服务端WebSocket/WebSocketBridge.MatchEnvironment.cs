using GrandUMI.Effects.Rules;
using GrandUMI.Game.Validation;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    private static object MatchEnvironmentMessage(MatchEnvironmentSnapshot snapshot) => new
    {
        proto = "MsgMatchEnvironment",
        revision = snapshot.Revision,
        queues = snapshot.Queues.ToDictionary(item => item.Key, item => new
        {
            name = item.Value.Name,
            allowedSets = item.Value.AllowedSets,
            bannedCards = item.Value.BannedCards,
        }),
    };

    internal static MatchEnvironmentSnapshot? PublishMatchEnvironment(string actor, string queue, long expectedRevision,
        string requestId, MatchEnvironment environment, CardRuleset rules)
    {
        lock (MatchQueueGate)
        {
            var store = MatchEnvironmentStore.Shared;
            var current = store.Current;
            if (current.Revision != expectedRevision || !ReferenceEquals(rules, CardRulesetManager.Current)) return null;
            var previous = current.Queues[queue];
            if (environment.Name == previous.Name && environment.AllowedSets.SequenceEqual(previous.AllowedSets) &&
                environment.BannedCards.SequenceEqual(previous.BannedCards)) return current;

            const string operation = "match_environment_publish";
            var detail = new { previous, environment, revision = expectedRevision + 1 };
            var correlation = RequirePrivilegedAuditIntent(actor, operation, queue, requestId, detail, "admin_site");
            MatchEnvironmentSnapshot published;
            try { published = store.Publish(queue, environment); }
            catch
            {
                CompletePrivilegedAudit(actor, operation, queue, correlation, "failed", detail, "admin_site");
                throw;
            }
            BroadcastAll(MatchEnvironmentMessage(published));
            foreach (var session in QueueFor(queue))
            {
                if (!session.IsMatching || session.MatchQueueKind != queue ||
                    environment.RejectDeck(session.Deck ?? "", rules) is not { } reason) continue;
                RebuildMatchQueue(session);
                SendMatchEnvironmentDenial(session, reason);
            }
            CompletePrivilegedAudit(actor, operation, queue, correlation, "success", detail, "admin_site");
            return published;
        }
    }

    private static void SendMatchEnvironmentDenial(WsSession session, string reason)
        => Send(session.SessionId, new { proto = "MsgEnterMatch", result = false, logStr = reason });
}
