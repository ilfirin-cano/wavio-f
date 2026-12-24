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

export type WaveOrder = {
  limit?: number;
  level?: WaveLevel;
  source?: WaveSource;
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
