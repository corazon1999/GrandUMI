using System.Buffers;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace GrandUMI;

/// <summary>
/// WebSocket 状态快照线协议：同一消息对象只序列化一次，并可基于该连接最后真正发出的完整状态生成增量。
/// 增量只在顶层以及 my/opponent 的直接属性层合并，数组和更深层对象仍整体替换，保持语义简单可回退。
/// </summary>
public static class SnapshotWireCodec
{
    private const int FullSnapshotInterval = 32;
    private const double MinimumSavingRatio = 0.90;
    // 同一视角的观战广播会同时命中多个发送线程。弱表的工厂可能并发调用，只让胜出的项执行编码。
    private static readonly ConditionalWeakTable<object, Lazy<PreparedPayload>> PayloadCache = new();
    private static readonly ConditionalWeakTable<object, Lazy<byte[]>> NotificationCache = new();
    private static readonly HashSet<string> ForceFullActions = new(StringComparer.Ordinal)
    {
        "GameStart", "Resync", "SpectateJoin",
    };

    public sealed record EncodedPayload(
        byte[] Bytes,
        bool IsStateSnapshot,
        bool IsDelta,
        JsonElement? NewBaseline,
        int Tick,
        int DeltasSinceFull);

    // 入队时已区分对局快照和普通通知。广播通知只需要线上的字节，不必再解析为 JSON 树。
    internal static byte[] EncodeNotification(object data)
        => NotificationCache.GetValue(data, static value => new(() => JsonSerializer.SerializeToUtf8Bytes(value))).Value;

    /// <summary>编码一条消息；调用方只应在 SendAsync 成功后提交返回的新基线。</summary>
    public static EncodedPayload Encode(
        object data,
        bool supportsDelta,
        JsonElement? baseline,
        int baselineTick,
        int deltasSinceFull)
    {
        var prepared = PayloadCache.GetValue(data, static value => new(() => Prepare(value))).Value;
        if (!prepared.Full.IsStateSnapshot)
            return prepared.Full with { DeltasSinceFull = deltasSinceFull };

        var mustSendFull = !supportsDelta
            || baseline is null
            || baselineTick < 0
            || prepared.Full.Tick <= baselineTick
            || deltasSinceFull >= FullSnapshotInterval
            || prepared.ForceFull;

        if (mustSendFull)
            return prepared.Full;

        return prepared.GetDelta(baseline.GetValueOrDefault(), baselineTick, deltasSinceFull + 1);
    }

    /// <summary>按与前端相同的规则重建增量，供跨协议回归测试验证逐字段等价。</summary>
    public static JsonElement ApplyDelta(JsonElement baseline, JsonElement delta)
    {
        var root = JsonNode.Parse(baseline.GetRawText())?.AsObject()
            ?? throw new InvalidOperationException("完整快照不是 JSON 对象");
        var changes = delta.GetProperty("changes");
        foreach (var property in changes.EnumerateObject())
        {
            if (property.Name is "my" or "opponent"
                && property.Value.ValueKind == JsonValueKind.Object
                && root[property.Name] is JsonObject player)
            {
                foreach (var playerProperty in property.Value.EnumerateObject())
                    player[playerProperty.Name] = JsonNode.Parse(playerProperty.Value.GetRawText());
                continue;
            }

            root[property.Name] = JsonNode.Parse(property.Value.GetRawText());
        }

        root["proto"] = "MsgGameState";
        root["tick"] = delta.GetProperty("tick").GetInt32();
        return JsonSerializer.SerializeToElement(root);
    }

    private static PreparedPayload Prepare(object data)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(data);
        var root = JsonElement.Parse(bytes);
        var isState = root.ValueKind == JsonValueKind.Object
            && root.TryGetProperty("proto", out var proto)
            && string.Equals(proto.GetString(), "MsgGameState", StringComparison.Ordinal);
        if (!isState)
            return new PreparedPayload(new EncodedPayload(bytes, false, false, null, -1, 0), true);

        var tick = root.TryGetProperty("tick", out var tickElement) && tickElement.TryGetInt32(out var parsedTick)
            ? parsedTick
            : -1;
        var lastAction = root.TryGetProperty("lastAction", out var actionElement)
            ? actionElement.GetString() ?? ""
            : "";
        return new PreparedPayload(new EncodedPayload(bytes, true, false, root, tick, 0),
            ForceFullActions.Contains(lastAction));
    }

    private static byte[] BuildDelta(JsonElement baseline, int baselineTick, JsonElement current, int currentTick)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using var writer = new Utf8JsonWriter(buffer);
        writer.WriteStartObject();
        writer.WriteString("proto", "MsgGameStateDelta");
        writer.WriteNumber("baseTick", baselineTick);
        writer.WriteNumber("tick", currentTick);
        writer.WritePropertyName("changes");
        writer.WriteStartObject();

        foreach (var property in current.EnumerateObject())
        {
            if (property.Name is "proto" or "tick") continue;
            var hadPrevious = baseline.TryGetProperty(property.Name, out var previous);

            if (property.Name is "my" or "opponent"
                && property.Value.ValueKind == JsonValueKind.Object
                && hadPrevious
                && previous.ValueKind == JsonValueKind.Object)
            {
                var changedPlayerProperties = property.Value.EnumerateObject()
                    .Where(item => !previous.TryGetProperty(item.Name, out var oldValue)
                        || !SameValue(item.Value, oldValue))
                    .ToArray();
                if (changedPlayerProperties.Length == 0) continue;

                writer.WritePropertyName(property.Name);
                writer.WriteStartObject();
                foreach (var changed in changedPlayerProperties)
                {
                    writer.WritePropertyName(changed.Name);
                    changed.Value.WriteTo(writer);
                }
                writer.WriteEndObject();
                continue;
            }

            if (hadPrevious && SameValue(property.Value, previous)) continue;
            writer.WritePropertyName(property.Name);
            property.Value.WriteTo(writer);
        }

        writer.WriteEndObject();
        writer.WriteEndObject();
        writer.Flush();
        return buffer.WrittenSpan.ToArray();
    }

    // 未变化的牌组、场面和历史通常逐字节相同。字节不同仍需按 JSON 语义比较。
    private static bool SameValue(JsonElement left, JsonElement right)
        => (left.ValueKind is JsonValueKind.Array or JsonValueKind.Object &&
            JsonMarshal.GetRawUtf8Value(left).SequenceEqual(JsonMarshal.GetRawUtf8Value(right)))
            || JsonElement.DeepEquals(left, right);

    private sealed class PreparedPayload(EncodedPayload full, bool forceFull)
    {
        public EncodedPayload Full { get; } = full;
        public bool ForceFull { get; } = forceFull;

        // 每个目标帧只保留最近一种基线，不按连接累积，也不持有上一个 PreparedPayload。
        // Span 的 == 要求底层地址和长度相同。仅 tick 相同不足以复用，尤其是切换观战视角时。
        private sealed record Delta(JsonElement Baseline, int Tick, EncodedPayload Result)
        {
            public bool Matches(JsonElement baseline, int tick)
                => Tick == tick && JsonMarshal.GetRawUtf8Value(Baseline) == JsonMarshal.GetRawUtf8Value(baseline);
        }
        private Delta? _delta;

        public EncodedPayload GetDelta(JsonElement baseline, int baselineTick, int count)
        {
            var cached = Volatile.Read(ref _delta);
            if (cached is null || !cached.Matches(baseline, baselineTick))
                cached = PrepareDelta(baseline, baselineTick, count);

            // 断线恢复或周期性全量帧可能令同基线的连接计数不同。只复用字节，不覆盖各自的计数。
            var result = cached.Result;
            return !result.IsDelta || result.DeltasSinceFull == count
                ? result : result with { DeltasSinceFull = count };
        }

        private Delta PrepareDelta(JsonElement baseline, int baselineTick, int count)
        {
            lock (this)
            {
                if (_delta is { } existing && existing.Matches(baseline, baselineTick))
                    return existing;

                var bytes = BuildDelta(baseline, baselineTick, Full.NewBaseline!.Value, Full.Tick);
                var result = bytes.Length >= Full.Bytes.Length * MinimumSavingRatio
                    ? Full : Full with { Bytes = bytes, IsDelta = true, DeltasSinceFull = count };
                // Parse 返回的独立元素调用 Clone 不复制；外部临时文档则需独立保存。
                var delta = new Delta(baseline.Clone(), baselineTick, result);
                Volatile.Write(ref _delta, delta);
                return delta;
            }
        }
    }
}
