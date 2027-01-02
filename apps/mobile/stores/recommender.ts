import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createDynamicScopedStorage } from "@/config/storage";
import { isSameAbout } from "@/services/recommender/about";
import type { RecommenderFeed } from "@/services/recommender/feeds";
import type { WaveAbout } from "@/services/recommender/types";
import { currentAuthScope } from "@/stores/auth";
import createSelectors from "@/utils/createSelectors";

export type OpenPortion = {
  id: string;
  // Positions of the portion already dealt with, so none is queued twice.
  handled: number[];
  orderedAt?: number;
  // Portions a newer order overtook, still counted against the backlog limit.
  // They outlive the portion itself, whose id is then empty.
  overtaken?: { id: string; orderedAt: number }[];
};

// How the last order is going, for the settings screen. Not persisted.
export type PortionReport = {
  picked: number;
  downloaded: number;
  pending: number;
  problem: string | null;
};

// The listener's own wave, or one around a track, an artist or the favorites.
export type WaveKind = "wave" | "request";

// A requested wave: around a track, an artist or the favorites.
export type RequestWave = {
  // Empty while it is being ordered, and when that failed.
  portionId: string;
  kind: WaveAbout["kind"];
  label: string;
  // What to order it with again.
  about?: WaveAbout;
  // The order to start it over that the service has not confirmed yet.
  owedRequest?: string;
};

// The listener's own wave being started over. Its playlist empties before the
// first new track is there, so until then the queue is not matched to it.
export type WaveRestart = {
  playlistId: string;
  request: string;
  // Empty until the service has confirmed the order.
  portionId: string;
  at: number;
};

// The listed tracks of the wave playing last that have been in the queue. One of
// them that isn't there any more was played or taken out by hand.
export type WaveSeen = { playlistId: string; ids: string[] };

// A wave that can be asked for again.
export type RecentWave = { label: string; about: WaveAbout };

// Connection to the self-hosted recommendation service, per (server, user): it
// downloads into the library of one music server.
interface RecommenderStore {
  serverUrl: string;
  apiKey: string;
  isConnected: boolean;
  // Playlist id → what the service tops it up with.
  linkedPlaylists: Record<string, RecommenderFeed>;
  // Playlist id → the portion ordered for it and not finished yet. Persisted,
  // so tracks that got ready while the app was closed are still picked up.
  openPortions: Record<string, OpenPortion>;
  report: PortionReport | null;
  // The one on the wave's screen: opened, started or played last.
  requestWave: RequestWave | null;
  // The one the queue plays from, once another is on the screen.
  playedWave: RequestWave | null;
  // Positions of a portion that are in the queue already.
  requestQueued: { portionId: string; positions: number[] } | null;
  recentWaves: RecentWave[];
  restart: WaveRestart | null;
  waveSeen: WaveSeen | null;
  // The wave being waited for, with nothing to play yet. Not persisted.
  preparing: WaveKind | null;
  setRequestWave: (wave: RequestWave) => void;
  setPlayedWave: (wave: RequestWave | null) => void;
  // Puts what a wave has become in its place, wherever it is kept.
  updateWave: (portionId: string, wave: RequestWave) => void;
  dropWave: (portionId: string) => void;
  setRequestQueued: (portionId: string, positions: number[]) => void;
  rememberWave: (wave: RecentWave) => void;
  setRestart: (restart: WaveRestart | null) => void;
  setWaveSeen: (waveSeen: WaveSeen) => void;
  setPreparing: (preparing: WaveKind | null) => void;
  setReport: (report: PortionReport | null) => void;
  setConfig: (config: { serverUrl: string; apiKey: string }) => void;
  setConnected: (connected: boolean) => void;
  linkPlaylist: (playlistId: string, feed: RecommenderFeed) => void;
  unlinkPlaylist: (playlistId: string) => void;
  openPortion: (playlistId: string, portionId: string) => void;
  markHandled: (playlistId: string, positions: number[]) => void;
  closePortion: (playlistId: string) => void;
  forgetOvertaken: (playlistId: string, portionIds: string[]) => void;
  clearConfig: () => void;
  __reset: () => void;
}

const initialState = {
  serverUrl: "",
  apiKey: "",
  isConnected: false,
  linkedPlaylists: {} as Record<string, RecommenderFeed>,
  openPortions: {} as Record<string, OpenPortion>,
  report: null as PortionReport | null,
  requestWave: null as RequestWave | null,
  playedWave: null as RequestWave | null,
  requestQueued: null as RecommenderStore["requestQueued"],
  recentWaves: [] as RecentWave[],
  restart: null as WaveRestart | null,
  waveSeen: null as WaveSeen | null,
  preparing: null as WaveKind | null,
};

const without = <T>(record: Record<string, T>, id: string) => {
  if (!(id in record)) return record;
  const { [id]: _, ...rest } = record;
  return rest;
};

const MAX_OVERTAKEN = 30;
const MAX_RECENT_WAVES = 10;

function overtakenBy(portionId: string, previous: OpenPortion | undefined) {
  if (!previous) return [];
  const { id, orderedAt = 0, overtaken = [] } = previous;
  return [...overtaken, { id, orderedAt }]
    .filter((portion) => portion.id && portion.id !== portionId)
    .slice(-MAX_OVERTAKEN);
}

const useRecommenderBase = create<RecommenderStore>()(
  persist(
    (set) => ({
      ...initialState,

      __reset: () => {
        set(() => ({ ...initialState }));
      },

      setRequestWave: (requestWave) => {
        set({ requestWave });
      },
      setPlayedWave: (playedWave) => {
        set({ playedWave });
      },
      updateWave: (portionId, wave) => {
        set(({ requestWave, playedWave }) => ({
          requestWave:
            requestWave?.portionId === portionId ? wave : requestWave,
          playedWave: playedWave?.portionId === portionId ? wave : playedWave,
        }));
      },
      dropWave: (portionId) => {
        set(({ requestWave, playedWave }) => ({
          requestWave:
            requestWave?.portionId === portionId ? null : requestWave,
          playedWave: playedWave?.portionId === portionId ? null : playedWave,
        }));
      },
      setRequestQueued: (portionId, positions) => {
        set({ requestQueued: { portionId, positions } });
      },
      rememberWave: (wave) => {
        set((state) => ({
          recentWaves: [
            wave,
            ...state.recentWaves.filter(
              ({ about }) => !isSameAbout(about, wave.about),
            ),
          ].slice(0, MAX_RECENT_WAVES),
        }));
      },
      setRestart: (restart) => {
        set({ restart });
      },
      setWaveSeen: (waveSeen) => {
        set({ waveSeen });
      },
      setPreparing: (preparing) => {
        set({ preparing });
      },
      setReport: (report) => {
        set({ report });
      },
      // Portion ids belong to one listener of one service, and the key says which
      // listener, so another address or key drops them.
      setConfig: ({ serverUrl, apiKey }) => {
        set((state) => {
          const isSame =
            serverUrl === state.serverUrl && apiKey === state.apiKey;
          return {
            serverUrl,
            apiKey,
            openPortions: isSame ? state.openPortions : {},
            requestWave: isSame ? state.requestWave : null,
            playedWave: isSame ? state.playedWave : null,
            restart: isSame ? state.restart : null,
          };
        });
      },
      setConnected: (isConnected) => {
        set({ isConnected });
      },
      linkPlaylist: (playlistId, feed) => {
        set((state) => ({
          linkedPlaylists: { ...state.linkedPlaylists, [playlistId]: feed },
        }));
      },
      unlinkPlaylist: (playlistId) => {
        set((state) => ({
          linkedPlaylists: without(state.linkedPlaylists, playlistId),
          openPortions: without(state.openPortions, playlistId),
          restart:
            state.restart?.playlistId === playlistId ? null : state.restart,
        }));
      },
      openPortion: (playlistId, portionId) => {
        set((state) => ({
          openPortions: {
            ...state.openPortions,
            [playlistId]: {
              id: portionId,
              handled: [],
              orderedAt: Date.now(),
              overtaken: overtakenBy(portionId, state.openPortions[playlistId]),
            },
          },
        }));
      },
      markHandled: (playlistId, positions) => {
        set((state) => {
          const portion = state.openPortions[playlistId];
          if (!portion || positions.length === 0) return state;
          return {
            openPortions: {
              ...state.openPortions,
              [playlistId]: {
                ...portion,
                handled: [...new Set([...portion.handled, ...positions])],
              },
            },
          };
        });
      },
      closePortion: (playlistId) => {
        set((state) => {
          const overtaken = state.openPortions[playlistId]?.overtaken ?? [];
          return {
            openPortions:
              overtaken.length === 0
                ? without(state.openPortions, playlistId)
                : {
                    ...state.openPortions,
                    [playlistId]: { id: "", handled: [], overtaken },
                  },
          };
        });
      },
      forgetOvertaken: (playlistId, portionIds) => {
        set((state) => {
          const portion = state.openPortions[playlistId];
          if (!portion?.overtaken) return state;
          return {
            openPortions: {
              ...state.openPortions,
              [playlistId]: {
                ...portion,
                overtaken: portion.overtaken.filter(
                  ({ id }) => !portionIds.includes(id),
                ),
              },
            },
          };
        });
      },
      clearConfig: () => {
        set({
          serverUrl: "",
          apiKey: "",
          isConnected: false,
          openPortions: {},
          requestWave: null,
          playedWave: null,
          restart: null,
          report: null,
        });
      },
    }),
    {
      name: "recommenderStore",
      storage: createJSONStorage(() =>
        createDynamicScopedStorage(currentAuthScope),
      ),
      skipHydration: true,
      partialize: (state) => ({
        serverUrl: state.serverUrl,
        apiKey: state.apiKey,
        isConnected: state.isConnected,
        linkedPlaylists: state.linkedPlaylists,
        openPortions: state.openPortions,
        requestWave: state.requestWave,
        playedWave: state.playedWave,
        requestQueued: state.requestQueued,
        recentWaves: state.recentWaves,
        restart: state.restart,
        waveSeen: state.waveSeen,
      }),
    },
  ),
);

const useRecommender = createSelectors(useRecommenderBase);

export function findKnownWave(
  portionId: string | undefined,
): RequestWave | null {
  const { requestWave, playedWave } = useRecommenderBase.getState();
  if (!portionId) return null;
  return (
    [requestWave, playedWave].find((wave) => wave?.portionId === portionId) ??
    null
  );
}

export default useRecommender;
export { useRecommenderBase };
