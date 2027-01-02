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
  | { kind: "starred" }
  | { kind: "precise" };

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
  // Where it stands in the wave's playlist. Unset before service 0.0.35.
  place?: number | null;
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
  // Null while the wave goes by the shares common to all. Unset before service
  // 0.0.38, as the one below.
  source_shares?: SourceShares | null;
  // Percent of the artist's own songs in the wave by artist.
  own_share?: number;
};

export type WaveChanges = Partial<
  Pick<WaveInfo, "level" | "source_shares" | "own_share">
>;

// A requested wave the service keeps, to be gone on with at any time.
export type SavedWave = {
  // Also the id of the portion that holds its tracks.
  id: string;
  about: WaveAbout;
  title: string;
  tracks: number;
  unheard: number;
  pending: number;
  picking: boolean;
  created: number;
  heard: number | null;
  // A newer wave may take its place.
  replaceable: boolean;
};

export type SavedWaves = { waves: SavedWave[]; limit: number };

export type CatalogKind = "track" | "artist";

// A track or an artist found outside the library.
export type CatalogItem = {
  // The same for a track found and for its download.
  key: string;
  artist: string;
  // Empty for an artist.
  title: string;
  cover: string | null;
  url: string;
  sources: string[];
};

export type CatalogResult = {
  items: CatalogItem[];
  // The catalogs that didn't answer.
  errors: string[];
};

export type SingleDownload = Pick<
  PortionItem,
  "artist" | "title" | "state" | "percent" | "navidrome_id" | "reason"
> & { key: string };

export type SingleDownloads = {
  items: SingleDownload[];
  done: boolean;
  paused: boolean;
  slskd_error: string | null;
  navidrome_error: string | null;
};

export type WaveCatalog = {
  waves: WaveInfo[];
  levels: { id: WaveLevel; title: string }[];
  // The rest came with service 0.0.38.
  sources?: WaveOption[];
  // The ones common to all waves.
  source_shares?: SourceShares;
  // Whether this key may change what is shared by everyone.
  editable?: boolean;
};

export type WaveOption = { id: string; title: string };

// Percents by source, a hundred in all.
export type SourceShares = Record<string, number>;

export type PickSettingValue = number | SourceShares;

// How the service picks tracks, for all waves and listeners.
export type PickSetting = { id: string; title: string; hint: string } & (
  | {
      type: "number" | "percent";
      value: number;
      min: number;
      max: number;
      step: number;
    }
  | { type: "shares"; value: SourceShares; options: WaveOption[] }
);

export type PickSettings = { settings: PickSetting[]; editable: boolean };
