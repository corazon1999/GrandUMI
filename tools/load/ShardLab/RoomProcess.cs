using GrandUMI.Game;

namespace ShardLab;

internal static class RoomProcess
{
    // 仅在本工具的子进程内装配目录，沿用项目实际的程序入口和完整游戏初始化流程。
    public static void Run(string port, string shard)
    {
        var directory = Environment.GetEnvironmentVariable("GRANDUMI_DATA_DIR");
        if (directory is null || !int.TryParse(shard, out var index) || index is < 0 or > 7 ||
            !int.TryParse(port, out var number) || number is < 1025 or > 65535 ||
            Path.GetFileName(directory) != shard || Directory.GetParent(directory) is not { } run ||
            run.Name.Length != 38 || !run.Name.StartsWith("shard-", StringComparison.Ordinal) ||
            !Guid.TryParseExact(run.Name[6..], "N", out _) ||
            Environment.GetEnvironmentVariable("GRANDUMI_NODE_ID") != $"{run.Name}-{index}" ||
            Environment.GetEnvironmentVariable("GRANDUMI_ACCOUNT_DB") is not null)
            throw new InvalidOperationException("房间进程只能加载本轮隔离目录");

        using var rooms = new RoomIndex(run.FullName, index);
        GameRoomManager.RoomDirectory = rooms;
        // 网关异常退出时，重定向管道自动关闭，避免实验进程孤立运行。
        var parent = new Thread(() =>
        {
            try { Console.In.ReadLine(); } catch (IOException) { }
            Environment.Exit(0);
        }) { IsBackground = true, Name = "实验网关存活检查" };
        parent.Start();
        var entry = typeof(GameRoomManager).Assembly.EntryPoint
            ?? throw new InvalidOperationException("找不到游戏服务端入口");
        if (entry.Invoke(null, [new[] { port }]) is Task task) task.GetAwaiter().GetResult();
    }
}
