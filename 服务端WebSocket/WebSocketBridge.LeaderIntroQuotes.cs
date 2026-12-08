using GrandUMI.Game;

namespace GrandUMI;

public static partial class WebSocketBridge
{
    private static readonly object LeaderIntroPublishGate = new();

    private static object LeaderIntroQuoteMessage(LeaderIntroQuoteSnapshot snapshot) => new
    {
        proto = "MsgLeaderIntroQuotes",
        revision = snapshot.Revision,
        quotes = snapshot.Quotes,
    };

    internal static LeaderIntroQuoteSnapshot? PublishLeaderIntroQuote(string actor, string number, long expectedRevision,
        string requestId, string? quote)
    {
        lock (LeaderIntroPublishGate)
        {
            var store = LeaderIntroQuoteStore.Shared;
            var current = store.Current;
            if (current.Revision != expectedRevision) return null;
            var previous = current.Quotes.GetValueOrDefault(number);
            if (string.Equals(previous, quote, StringComparison.Ordinal)) return current;

            const string operation = "leader_intro_quote_publish";
            var detail = new { previous, quote, revision = expectedRevision + 1 };
            var correlation = RequirePrivilegedAuditIntent(actor, operation, number, requestId, detail, "admin_site");
            LeaderIntroQuoteSnapshot published;
            try { published = store.Publish(number, quote); }
            catch
            {
                CompletePrivilegedAudit(actor, operation, number, correlation, "failed", detail, "admin_site");
                throw;
            }
            BroadcastAll(LeaderIntroQuoteMessage(published));
            CompletePrivilegedAudit(actor, operation, number, correlation, "success", detail, "admin_site");
            return published;
        }
    }
}
