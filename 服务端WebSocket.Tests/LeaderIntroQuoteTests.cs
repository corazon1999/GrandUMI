using GrandUMI.Game;
using Xunit;

namespace GrandUMI.Tests;

public sealed class LeaderIntroQuoteTests
{
    [Fact]
    public void PublishedQuoteAndRestorationSurviveReload()
    {
        var root = Environment.GetEnvironmentVariable("GRANDUMI_TEST_TEMP_ROOT")
            ?? throw new InvalidOperationException("领航台词测试必须设置 GRANDUMI_TEST_TEMP_ROOT。");
        var path = Path.Combine(root, $"leader-intro-{Guid.NewGuid():N}.json");
        const string number = "OP15-001";
        const string quote = "轮到我的领航出场了！";
        try
        {
            var store = new LeaderIntroQuoteStore(path);
            Assert.Equal(0, store.Current.Revision);
            Assert.Empty(store.Current.Quotes);
            Assert.False(string.IsNullOrWhiteSpace(LeaderIntroQuoteStore.DefaultFor(number, "验证领航")));
            Assert.Equal(1, store.Publish(number, LeaderIntroQuoteStore.Normalize($"  {quote}  ")).Revision);

            store = new LeaderIntroQuoteStore(path);
            Assert.Equal(1, store.Current.Revision);
            Assert.Equal(quote, store.Current.Quotes[number]);
            Assert.Equal(2, store.Publish(number, LeaderIntroQuoteStore.Normalize(" ")).Revision);
            var restored = new LeaderIntroQuoteStore(path).Current;
            Assert.Equal(2, restored.Revision);
            Assert.Empty(restored.Quotes);
        }
        finally
        {
            File.Delete(path);
        }
    }
}
