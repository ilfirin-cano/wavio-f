import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { searchCatalog } from "@/services/recommender";
import type { CatalogItem, CatalogKind } from "@/services/recommender/types";
import useRecommender from "@/stores/recommender";

const STALE_MS = 10 * 60_000;
const MIN_LENGTH = 2;
const NO_ITEMS: CatalogItem[] = [];

// Tracks or artists the recommendation service finds on the internet, whether
// or not they are in the library. The catalogs it asks put typos right.
export function useCatalogSearch(query: string, kind: CatalogKind) {
  const isConnected = useRecommender((store) => store.isConnected);
  const isEnabled = isConnected && query.length >= MIN_LENGTH;
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["recommender", "catalog", kind, query],
    queryFn: () => searchCatalog(query, kind),
    enabled: isEnabled,
    staleTime: STALE_MS,
    retry: false,
  });
  return {
    isEnabled,
    items: data?.items ?? NO_ITEMS,
    isSearching: isFetching,
    isError: !!error,
    // The service is older than 0.0.30.
    isUnsupported: axios.isAxiosError(error) && error.response?.status === 404,
    refetch,
  };
}
