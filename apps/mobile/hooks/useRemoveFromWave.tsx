import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import type { ServedWave } from "@/services/recommender";
import { removeFromWave } from "@/services/recommender/removeTrack";
import { logError } from "@/utils/log";
import { TOAST_DURATION } from "@/utils/toastDuration";

export function useRemoveFromWave() {
  const { t } = useTranslation();
  const toast = useToast();

  return useCallback(
    async (wave: ServedWave, songId: string | undefined) => {
      if (!songId) return;
      let failed = false;
      try {
        await removeFromWave(wave, songId);
      } catch (error) {
        failed = true;
        logError("[recommender] removing a track failed:", error);
      }
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action={failed ? "error" : "success"}>
            <ToastTitle>
              {failed
                ? t("app.shared.toastErrorTitle")
                : t("app.shared.toastSuccessTitle")}
            </ToastTitle>
            <ToastDescription>
              {failed
                ? t("app.wave.removeFailed")
                : t("app.playlists.removeTrackSuccessMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    },
    [t, toast],
  );
}
