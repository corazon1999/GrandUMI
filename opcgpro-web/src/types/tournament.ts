export interface TournamentSummary {
  requiresCode?: boolean; autoStart?: boolean;
  id: string; revision: number; name: string; owner: string; ownerName: string;
  status: string; capacity: number; format: string; startsAt: number;
  bestOf?: number; swissRounds?: number;
  archivedAt?: number | null;
  registrationOpensAt: number; registrationClosesAt: number;
  registered: number; mine: boolean; canManage: boolean;
  ownerQq?: string | null;
}
export interface TournamentContact { account: string; name: string; qq: string | null }
export interface TournamentTable {
  wins0?: number; wins1?: number;
  games?: { roomId: string; outcome: "p0" | "p1" | "draw"; reason: string; completedAt: number }[];
  id: string; number: number; player0: string | null; player1: string | null;
  seated0: boolean; seated1: boolean; status: string; roomId: string | null;
  startedAt: number | null; extraTurnLimit: number | null; outcome: string | null;
  timeLimitMs?: number | null; deadlineAt?: number | null; timeoutNotifiedAt?: number | null;
  originalOutcome: string | null; reason: string; confirmed: boolean;
  confirmedBy: string | null; confirmedAt: number | null;
}
export interface TournamentRound {
  number: number; stage: string; status: string; publishedAt: number; endReason: string;
  tables: TournamentTable[];
}
export interface TournamentStanding {
  account: string; name: string; points: number; wins: number; losses: number;
  byes: number; omw: number; oomw: number; rank: number; status: string; placement: number | null;
}
export interface TournamentDetail {
  eventRules?: {
    requiresCode: boolean; bannedLeaders: string[]; allowedLeaders: string[];
    hideLeaders: boolean; autoStart: boolean; startFailure?: string | null;
  };
  id: string; revision: number; name: string; description: string; owner: string;
  ownerName: string; status: string; capacity: number; format: string;
  archivedAt?: number | null;
  registrationOpensAt: number; registrationClosesAt: number; startsAt: number;
  rewards: string; announcement: string; reviewReason: string;
  swissRounds: number; cutSize: number; managers: string[]; judges: string[];
  bestOf?: number;
  configuredSwissRounds?: number | null; configuredCutSize?: number | null;
  startedEntrantCount?: number; actualStartedAt?: number | null; canHost?: boolean;
  resultVisibility?: "private" | "results" | "decks"; sharingMyAwardDeck?: boolean;
  reputation?: number; reputationHistory?: { tournamentId: string; delta: number; score: number; reason: string; at: number }[];
  rulesetId: string; champion: string | null; canManage: boolean; canJudge: boolean;
  canReview: boolean; canEdit: boolean;
  contacts?: TournamentContact[];
  mine: { account: string; status: string; checkedIn: boolean; deckName: string; deckRaw: string; leaveReason?: string } | null;
  entrants: { account: string; name: string; status: string; checkedIn: boolean; leader: string; deckRaw: string | null; leaveReason?: string; leftAt?: number | null }[];
  standings: TournamentStanding[]; rounds: TournamentRound[];
  appeals: { id: string; tableId: string; account: string; description: string; status: string; resolution: string; at: number }[];
  audit: { at: number; actor: string; action: string; detail: string }[];
}
export interface TournamentResponse {
  reminders?: { available: boolean; subscribed: boolean };
  proto: "MsgTournament"; requestId: string; result: boolean; logStr?: string; accessDenied?: boolean;
  items?: TournamentSummary[]; canReview?: boolean; tournament?: TournamentDetail;
  confirmationToken?: string | null; serverNow?: number;
  replay?: unknown;
  unchanged?: boolean;
  roundsFrom?: number;
  participant?: TournamentParticipantUpdate;
}
export interface TournamentParticipantUpdate {
  id: string; revision: number;
  mine: TournamentDetail["mine"];
  table: TournamentTable | null;
}
export interface TournamentClock {
  bestOf?: number; wins0?: number; wins1?: number; gameNumber?: number;
  proto: "MsgTournamentClock"; tournamentId: string; name: string; round: number;
  stage: string; table: number; startedAt: number; deadline: number | null; isFinal?: boolean;
  extraTurnLimit: number | null; manual: boolean; serverNow: number;
  roomId?: string | null; contacts?: TournamentContact[];
  chatChannels?: ("players" | "spectators")[] | null;
}
export interface TournamentSeriesResult {
  proto: "MsgTournamentSeries"; roomId: string; gameNumber: number; seat: 0 | 1;
  outcome: "p0" | "p1" | "draw"; wins0: number; wins1: number; confirmed: boolean;
}
