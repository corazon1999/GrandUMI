const CLOUD_REPLAY_LINK_PREFIX = "grandumi_cloud_replay_link:";

export function rememberCloudReplayLink(localReplayId: string, cloudReplayId: string) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(`${CLOUD_REPLAY_LINK_PREFIX}${localReplayId}`, cloudReplayId);
}

export function readCloudReplayLink(localReplayId: string): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(`${CLOUD_REPLAY_LINK_PREFIX}${localReplayId}`);
}

/** 本地录制的房间号与云回放编号相同。只提交同一局的候选编号，归属仍由服务端校验。 */
export function feedbackReplayId(
  linkedId: string | null,
  frames: readonly { roomId?: string; viewerKind: string }[] | null,
): string | null {
  const valid = (id?: string | null): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(id);
  if (valid(linkedId)) return linkedId;
  if (!frames?.length) return null;
  const id = frames[0].roomId;
  return valid(id) && frames.every((frame) => frame.viewerKind === "player" && frame.roomId === id) ? id : null;
}
