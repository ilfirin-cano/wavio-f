import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { WaveEntry } from "@/hooks/useWaves";

// Names for the waves. One the app doesn't know yet goes by what the service
// calls it.
export function useWaveText() {
  const { t } = useTranslation();
  return useMemo(() => {
    const read = (key: string, fallback = "") =>
      t(key, { defaultValue: fallback });
    return {
      titleOf: ({ kind, title }: WaveEntry) =>
        read(`app.wave.kinds.${kind}.title`, title ?? kind),
      descriptionOf: ({ kind, description }: WaveEntry) =>
        read(`app.wave.kinds.${kind}.description`, description),
      levelOf: (level?: string) =>
        level ? read(`app.wave.levels.${level}`) || undefined : undefined,
    };
  }, [t]);
}
