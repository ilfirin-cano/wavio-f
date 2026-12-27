export type RecommenderConfig = {
  serverUrl: string;
  apiKey: string;
};

export type RecommenderStatus = {
  ok: boolean;
  running: string | null;
  paused: boolean;
  slskd_error: string | null;
  navidrome: boolean;
};

export type WaveLevel = "known" | "mixed" | "rare";

export type WaveSource =
  | "auto"
  | "all"
  | "yandex"
  | "deezer"
  | "listenbrainz"
  | "youtube";

export type WaveAbout =
  | { kind: "track"; artist: string; title: string }
  | { kind: "artist"; artist: string }
  | { kind: "starred" };

export type WaveOrder = {
  limit?: number;
  level?: WaveLevel;
  source?: WaveSource;
  // Without it the order is for the listener's own wave.
  about?: WaveAbout;
  // Starts the listener's own wave over instead of adding to it.
  fresh?: boolean;
  // Tracks left in the queue: with music ahead the service takes its time to
  // pick better ones.
  ahead?: number;
  // The order's own id. The service carries one out only once.
  request?: string;
};

export type PortionOrdered = {
  id: string;
  started: boolean;
};

export type PortionItemState =
  | "waiting"
  | "searching"
  | "downloading"
  | "indexing"
  | "ready"
  | "found"
  | "not_found"
  | "failed"
  | "removed";

export type PortionItem = {
  position: number;
  artist: string;
  title: string;
  source: string;
  state: PortionItemState;
  percent: number | null;
  // The song's id in Navidrome, set once `state` is "ready".
  navidrome_id: string | null;
  // When it became new for the wave, in seconds. Unset before service 0.0.29.
  added?: number | null;
  reason: string | null;
};

export type Portion = {
  id: string;
  created: number;
  picking: boolean;
  done: boolean;
  error: string | null;
  ready: number;
  items: PortionItem[];
  paused: boolean;
  slskd_error: string | null;
  navidrome_error: string | null;
};

// What is in the listener's own wave, whoever ordered it.
export type MyWaveState = {
  portion: string | null;
  picking: boolean;
  paused: boolean;
  problem: string | null;
  tracks: { navidrome_id: string; added: number }[];
  pending: Pick<
    PortionItem,
    "artist" | "title" | "source" | "state" | "percent"
  >[];
};

export type WaveInfo = {
  // "wave" is the listener's own, the rest are requested ones.
  kind: string;
  title: string;
  description: string;
  section: "main" | "now" | "choose";
  level: WaveLevel;
};

export type WaveCatalog = {
  waves: WaveInfo[];
  levels: { id: WaveLevel; title: string }[];
};
