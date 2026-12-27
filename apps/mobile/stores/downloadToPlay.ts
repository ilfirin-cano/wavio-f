import { create } from "zustand";
import type { CatalogItem } from "@/services/recommender/types";
import createSelectors from "@/utils/createSelectors";

// The track the "on its way" screen shows: the last one ordered from the search
// to be played as soon as it is downloaded.
type DownloadToPlayStore = {
  item: CatalogItem | null;
  // It is still going to start by itself.
  isWaiting: boolean;
  // The service couldn't be asked for it.
  orderFailed: boolean;
};

export const useDownloadToPlayBase = create<DownloadToPlayStore>()(() => ({
  item: null,
  isWaiting: false,
  orderFailed: false,
}));

export default createSelectors(useDownloadToPlayBase);
