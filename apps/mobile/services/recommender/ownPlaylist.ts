import { queryClient } from "@/config/queryClient";
import { isOwnPlaylist } from "@/services/offline/autoDownloadPlan";
import type { Playlist } from "@/services/openSubsonic/types";
import { useAuthBase } from "@/stores/auth";

// The service gives every listener playlists of the same names, and an
// administrator of the music server is shown those of all of them.
export const isOwnServicePlaylist = (
  playlist: Playlist | undefined,
  name: string,
): boolean =>
  playlist?.name === name &&
  isOwnPlaylist(playlist, useAuthBase.getState().username ?? "");

// The same for a playlist known only by its id, as the source of a queue is.
export function isOwnServiceSource(
  source: { id?: string; name?: string },
  name: string,
): boolean {
  if (source.name !== name) return false;
  const known = queryClient.getQueryData<{ playlist?: Playlist }>([
    "playlist",
    source.id,
  ])?.playlist;
  return !known || isOwnServicePlaylist({ ...known, name }, name);
}
