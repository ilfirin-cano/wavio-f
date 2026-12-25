import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createDynamicScopedStorage } from "@/config/storage";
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

// The last requested wave. The service keeps only one of them.
export type RequestWave = {
  // Empty while it is being ordered, and when that failed.
  portionId: string;
  kind: WaveAbout["kind"];
  label: string;
  // What to order it with again.
  about?: WaveAbout;
};

export type RequestProgress = {
  // Positions of the wave's portion that are in the queue already.
  queued: number[];
  // The service goes on adding tracks to the wave.
  growing: boolean;
};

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
  requestWave: RequestWave | null;
  requestProgress: RequestProgress;
  // The wave being waited for, with nothing to play yet. Not persisted.
  preparing: WaveKind | null;
  setRequestWave: (wave: RequestWave) => void;
  setRequestProgress: (progress: Partial<RequestProgress>) => void;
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

const NO_PROGRESS: RequestProgress = { queued: [], growing: false };

const initialState = {
  serverUrl: "",
  apiKey: "",
  isConnected: false,
  linkedPlaylists: {} as Record<string, RecommenderFeed>,
  openPortions: {} as Record<string, OpenPortion>,
  report: null as PortionReport | null,
  requestWave: null as RequestWave | null,
  requestProgress: NO_PROGRESS,
  preparing: null as WaveKind | null,
};

const without = <T>(record: Record<string, T>, id: string) => {
  if (!(id in record)) return record;
  const { [id]: _, ...rest } = record;
  return rest;
};

const MAX_OVERTAKEN = 30;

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
        set({ requestWave, requestProgress: NO_PROGRESS });
      },
      setRequestProgress: (progress) => {
        set((state) => ({
          requestProgress: { ...state.requestProgress, ...progress },
        }));
      },
      setPreparing: (preparing) => {
        set({ preparing });
      },
      setReport: (report) => {
        set({ report });
      },
      // Portion ids belong to one service, so another address drops them.
      setConfig: ({ serverUrl, apiKey }) => {
        set((state) => ({
          serverUrl,
          apiKey,
          openPortions: serverUrl === state.serverUrl ? state.openPortions : {},
          requestWave: serverUrl === state.serverUrl ? state.requestWave : null,
        }));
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
        requestProgress: state.requestProgress,
      }),
    },
  ),
);

const useRecommender = createSelectors(useRecommenderBase);

export default useRecommender;
export { useRecommenderBase };
