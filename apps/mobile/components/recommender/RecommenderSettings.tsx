import { useTranslation } from "react-i18next";
import NumberRow from "@/components/recommender/NumberRow";
import SourceSharesRows from "@/components/recommender/SourceSharesRows";
import SettingsNotice from "@/components/settings/SettingsNotice";
import { SettingsSectionTitle } from "@/components/settings/SettingsRows";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import {
  useChangeRecommenderSetting,
  useRecommenderSettings,
} from "@/hooks/useRecommenderSettings";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import type { PickSettingValue } from "@/services/recommender/types";

// The service names and describes its own settings, so a new one shows up here
// without an update of the app.
export default function RecommenderSettings() {
  const { t } = useTranslation();
  const { showErrorToast } = useSettingsToast();
  const { settings, isEditable, isUnsupported } = useRecommenderSettings();
  const { mutate } = useChangeRecommenderSetting();

  const save = (id: string, value: PickSettingValue) =>
    mutate(
      { id, value },
      { onError: () => showErrorToast(t("app.wave.levelError")) },
    );

  if (isUnsupported) {
    return (
      <SettingsNotice
        tone="info"
        message={t("app.settings.integrations.recommender.settingsUnsupported")}
      />
    );
  }
  if (settings.length === 0) return null;
  return (
    <VStack>
      <SettingsSectionTitle
        title={t("app.settings.integrations.recommender.settingsTitle")}
      />
      <Text className="text-primary-100 text-sm mt-2">
        {t(
          isEditable
            ? "app.settings.integrations.recommender.settingsHint"
            : "app.settings.integrations.recommender.settingsReadOnly",
        )}
      </Text>
      {settings.map((setting) => {
        if (setting.type === "shares") {
          return (
            <VStack key={setting.id} className="py-3">
              <Heading className="text-white font-normal" size="md">
                {setting.title}
              </Heading>
              <Text className="text-primary-100 text-sm mt-2">
                {setting.hint}
              </Text>
              <VStack className="pl-4">
                <SourceSharesRows
                  sources={setting.options}
                  shares={setting.value}
                  disabled={!isEditable}
                  onChange={(shares) => save(setting.id, shares)}
                />
              </VStack>
            </VStack>
          );
        }
        if (setting.type !== "number" && setting.type !== "percent") {
          return null;
        }
        return (
          <NumberRow
            key={setting.id}
            testID={`setting-${setting.id}`}
            label={setting.title}
            description={setting.hint}
            value={setting.value}
            min={setting.min}
            max={setting.max}
            step={setting.step}
            isPercent={setting.type === "percent"}
            disabled={!isEditable}
            onChange={(value) => save(setting.id, value)}
          />
        );
      })}
    </VStack>
  );
}
