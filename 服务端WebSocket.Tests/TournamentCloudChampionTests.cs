using GrandUMI.Game.Ranked;
using GrandUMI.Game.Tournaments;
using GrandUMI.Persistence;
using Xunit;

namespace GrandUMI.Tests;

public sealed partial class TournamentStoreTests
{
    [Theory]
    [InlineData(4, "IV")]
    [InlineData(9, "IX")]
    [InlineData(20, "XX")]
    [InlineData(44, "XLIV")]
    [InlineData(1994, "MCMXCIV")]
    public void 冠军等级使用罗马数字(int count, string roman)
        => Assert.Equal("云赛事冠军 " + roman, RankedStore.CloudTitle(count));

    [Fact]
    public void 历史冠军含归档按主办绑定筛选且重启和重复保存不重发()
    {
        var path = Path.Combine(_root, "rank.db");
        var ranked = new RankedStore(path);
        void Sync(TournamentStore store) => store.SyncCloudChampions(ranked, _ =>
            new Dictionary<string, TournamentAccountContact>
            {
                ["host"] = new("host", "糊虎", "515187762"),
                ["other"] = new("other", "糊虎", "123456789")
            });
        string Finish(string? champion, string owner = "host", string status = "completed")
        {
            var id = Create().Id;
            _store.SystemUpdate(id, t =>
            {
                t.Status = status;
                t.Owner = owner;
                t.Champion = champion;
                return true;
            });
            return id;
        }
        var first = Finish("Winner");
        _store.SystemUpdate(first, t => { t.ArchivedAt = Now; return true; });
        Finish("winner");
        Finish("WINNER");
        Finish("winner", "other");
        Finish("winner", status: "cancelled");
        Finish(null);
        Sync(_store);
        Assert.Equal("云赛事冠军 III", Assert.Single(ranked.ReadSeasonTitleNotices("winner")).Title);
        ranked.EquipSeasonTitle("winner", "云赛事冠军 III");
        _store.SystemUpdate(first, t => { t.ArchivedAt = null; return true; });
        Sync(_store);
        Assert.Single(ranked.ReadSeasonTitleNotices("winner"));
        Finish("winner");
        _store.SyncCloudChampions(ranked, _ => throw new IOException("模拟查询失败"));
        Sync(_store);
        ranked = new RankedStore(path);
        Sync(new TournamentStore(Path.Combine(_root, "tournaments.db")));
        Assert.Equal("云赛事冠军 IV", Assert.Single(ranked.GetAdminTitleState("winner").Owned));
        Assert.Equal("云赛事冠军 IV", ranked.GetPublicEquippedSeasonTitle("winner"));
        Assert.Equal(2, ranked.ReadSeasonTitleNotices("winner").Count);
        Finish("new");
        Sync(_store);
        Assert.Equal("云赛事冠军 I", Assert.Single(ranked.GetAdminTitleState("new").Owned));
    }
}
