import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { WAVES_QUERY_KEY } from "@/hooks/useWaves";
import { changeSettings, fetchSettings } from "@/services/recommender";
import type {
  PickSetting,
  PickSettings,
  PickSettingValue,
} from "@/services/recommender/types";
import useRecommender from "@/stores/recommender";

export const PICK_SETTINGS_QUERY_KEY = ["recommender", "settings"];

export function useRecommenderSettings() {
  const isConnected = useRecommender((store) => store.isConnected);
  const { data, error } = useQuery({
    queryKey: PICK_SETTINGS_QUERY_KEY,
    queryFn: fetchSettings,
    enabled: isConnected,
    networkMode: "always",
    refetchOnMount: "always",
    retry: false,
  });
  return {
    settings: data?.settings ?? [],
    isEditable: data?.editable ?? false,
    // The service is older than 0.0.38.
    isUnsupported: axios.isAxiosError(error) && error.response?.status === 404,
  };
}

export function useChangeRecommenderSetting() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: PICK_SETTINGS_QUERY_KEY,
    // One after another, so that the last tap is the one that stays.
    scope: { id: "recommender-settings" },
    networkMode: "always",
    mutationFn: ({ id, value }: { id: string; value: PickSettingValue }) =>
      changeSettings({ [id]: value }),
    onMutate: async ({ id, value }) => {
      await queryClient.cancelQueries({ queryKey: PICK_SETTINGS_QUERY_KEY });
      queryClient.setQueryData<PickSettings>(
        PICK_SETTINGS_QUERY_KEY,
        (current) =>
          current && {
            ...current,
            settings: current.settings.map((setting) =>
              setting.id === id
                ? ({ ...setting, value } as PickSetting)
                : setting,
            ),
          },
      );
    },
    onSettled: () => {
      if (
        queryClient.isMutating({ mutationKey: PICK_SETTINGS_QUERY_KEY }) > 1
      ) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: WAVES_QUERY_KEY });
      return queryClient.invalidateQueries({
        queryKey: PICK_SETTINGS_QUERY_KEY,
      });
    },
  });
}
