import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createDynamicScopedStorage } from "@/config/storage";
import type { RecommenderFeed } from "@/services/recommender/feeds";
import { currentAuthScope } from "@/stores/auth";
import createSelectors from "@/utils/createSelectors";

export type OpenPortion = {
  id: string;
  // Positions of the portion already dealt with, so none is queued twice.
  handled: number[];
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
  setConfig: (config: { serverUrl: string; apiKey: string }) => void;
  setConnected: (connected: boolean) => void;
  linkPlaylist: (playlistId: string, feed: RecommenderFeed) => void;
  unlinkPlaylist: (playlistId: string) => void;
  openPortion: (playlistId: string, portionId: string) => void;
  markHandled: (playlistId: string, positions: number[]) => void;
  closePortion: (playlistId: string) => void;
  clearConfig: () => void;
  __reset: () => void;
}

const initialState = {
  serverUrl: "",
  apiKey: "",
  isConnected: false,
  linkedPlaylists: {} as Record<string, RecommenderFeed>,
  openPortions: {} as Record<string, OpenPortion>,
};

const without = <T>(record: Record<string, T>, id: string) => {
  if (!(id in record)) return record;
  const { [id]: _, ...rest } = record;
  return rest;
};

const useRecommenderBase = create<RecommenderStore>()(
  persist(
    (set) => ({
      ...initialState,

      __reset: () => {
        set(() => ({ ...initialState }));
      },

      // Portion ids belong to one service, so another address drops them.
      setConfig: ({ serverUrl, apiKey }) => {
        set((state) => ({
          serverUrl,
          apiKey,
          openPortions: serverUrl === state.serverUrl ? state.openPortions : {},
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
            [playlistId]: { id: portionId, handled: [] },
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
        set((state) => ({
          openPortions: without(state.openPortions, playlistId),
        }));
      },
      clearConfig: () => {
        set({
          serverUrl: "",
          apiKey: "",
          isConnected: false,
          openPortions: {},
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
      }),
    },
  ),
);

const useRecommender = createSelectors(useRecommenderBase);

export default useRecommender;
export { useRecommenderBase };
