import { useForm, useSelector } from "@tanstack/react-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import * as z from "zod";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import FieldError, {
  handleFieldBlur,
  showFieldError,
} from "@/components/forms/FieldError";
import UrlInputField from "@/components/forms/UrlInputField";
import RecommenderSettings from "@/components/recommender/RecommenderSettings";
import SettingsNotice from "@/components/settings/SettingsNotice";
import {
  SettingsSectionTitle,
  SettingsToggleRow,
} from "@/components/settings/SettingsRows";
import SettingsScreenScaffold from "@/components/settings/SettingsScreenScaffold";
import { FormControl } from "@/components/ui/form-control";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { usePlaylists } from "@/hooks/backend/usePlaylists";
import { PICK_SETTINGS_QUERY_KEY } from "@/hooks/useRecommenderSettings";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import { fetchStatus, testConnection } from "@/services/recommender";
import { linkServicePlaylists } from "@/services/recommender/linkPlaylists";
import useRecommender from "@/stores/recommender";
import { logError } from "@/utils/log";

const configSchema = z.object({
  serverUrl: z.string().trim().min(1),
  apiKey: z.string().trim().min(1),
});

const STATUS_QUERY_KEY = ["recommender", "status"];

export default function RecommenderScreen() {
  const { t } = useTranslation();
  const { showSuccessToast, showErrorToast } = useSettingsToast();
  const queryClient = useQueryClient();
  const [primary50] = Uniwind.getCSSVariable([
    "--color-primary-50",
  ]) as string[];

  const storedServerUrl = useRecommender((store) => store.serverUrl);
  const storedApiKey = useRecommender((store) => store.apiKey);
  const isConnected = useRecommender((store) => store.isConnected);
  const linkedPlaylists = useRecommender((store) => store.linkedPlaylists);
  const setConfig = useRecommender((store) => store.setConfig);
  const setConnected = useRecommender((store) => store.setConnected);
  const report = useRecommender((store) => store.report);
  const unlinkPlaylist = useRecommender((store) => store.unlinkPlaylist);
  const clearConfig = useRecommender((store) => store.clearConfig);
  const [isTesting, setIsTesting] = useState(false);

  const { data: status } = useQuery({
    queryKey: STATUS_QUERY_KEY,
    queryFn: fetchStatus,
    enabled: isConnected,
    // The service may sit on the local network with no internet around.
    networkMode: "always",
    refetchOnMount: "always",
  });
  const { data: playlistsData } = usePlaylists({}, { enabled: isConnected });
  const playlists = playlistsData?.playlists?.playlist;
  const linkedIds = Object.keys(linkedPlaylists);

  const form = useForm({
    defaultValues: { serverUrl: storedServerUrl, apiKey: storedApiKey },
    validators: { onChange: configSchema },
    onSubmit: async ({ value }) => {
      const serverUrl = value.serverUrl.trim();
      const apiKey = value.apiKey.trim();
      setIsTesting(true);
      try {
        const nextStatus = await testConnection({ serverUrl, apiKey });
        queryClient.setQueryData(STATUS_QUERY_KEY, nextStatus);
        setConfig({ serverUrl, apiKey });
        void queryClient.resetQueries({ queryKey: PICK_SETTINGS_QUERY_KEY });
        setConnected(true);
        form.reset({ serverUrl, apiKey });
        const names = await linkServicePlaylists().catch((error) => {
          logError("[recommender] linking playlists failed:", error);
          return [];
        });
        showSuccessToast(
          names.length > 0
            ? t("app.settings.integrations.recommender.connectionLinked", {
                names: names.join(", "),
              })
            : t("app.settings.integrations.recommender.connectionSuccess"),
        );
      } catch (error) {
        showErrorToast(
          axios.isAxiosError(error) && error.response?.status === 401
            ? t("app.settings.integrations.recommender.keyRejected")
            : t("app.settings.integrations.recommender.connectionFailed"),
        );
      } finally {
        setIsTesting(false);
      }
    },
  });
  const isDirty = useSelector(form.store, (state) => state.isDirty);

  const handleRemove = () => {
    clearConfig();
    queryClient.removeQueries({ queryKey: STATUS_QUERY_KEY });
    queryClient.removeQueries({ queryKey: PICK_SETTINGS_QUERY_KEY });
    form.reset({ serverUrl: "", apiKey: "" });
    showSuccessToast(t("app.settings.integrations.recommender.removedMessage"));
  };

  return (
    <SettingsScreenScaffold
      title={t("app.settings.integrations.recommender.title")}
    >
      <VStack className="gap-y-4">
        <Text className="text-primary-100 text-sm py-2">
          {t("app.settings.integrations.recommender.longDescription")}
        </Text>

        <form.Field name="serverUrl">
          {(field) => (
            <FormControl isInvalid={showFieldError(field)} className="mt-2">
              <Heading className="text-white font-normal mb-2" size="sm">
                {t("app.settings.integrations.recommender.serverUrlLabel")}
              </Heading>
              <Input className="border border-primary-600 bg-primary-600 data-[focus=true]:border-emerald-500 data-[invalid=true]:border-red-500 rounded-md px-4 py-2">
                <UrlInputField
                  value={field.state.value}
                  onChangeText={field.handleChange}
                  onBlur={() => handleFieldBlur(field)}
                  placeholder="192.168.1.10:8090"
                  placeholderTextColor={primary50}
                />
              </Input>
              <FieldError field={field} />
            </FormControl>
          )}
        </form.Field>

        <form.Field name="apiKey">
          {(field) => (
            <FormControl isInvalid={showFieldError(field)} className="mt-2">
              <Heading className="text-white font-normal mb-2" size="sm">
                {t("app.settings.integrations.recommender.apiKeyLabel")}
              </Heading>
              <Input className="border border-primary-600 bg-primary-600 data-[focus=true]:border-emerald-500 data-[invalid=true]:border-red-500 rounded-md px-4 py-2">
                <InputField
                  value={field.state.value}
                  onChangeText={field.handleChange}
                  onBlur={() => handleFieldBlur(field)}
                  className="text-md text-white"
                  placeholder={t(
                    "app.settings.integrations.recommender.apiKeyPlaceholder",
                  )}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                />
              </Input>
              <Text className="text-primary-100 text-xs mt-2">
                {t("app.settings.integrations.recommender.apiKeyHint")}
              </Text>
              <FieldError field={field} />
            </FormControl>
          )}
        </form.Field>

        <HStack className="items-center justify-center gap-x-4 mt-2">
          <FadeOutScaleDown
            disabled={isTesting}
            onPress={() => {
              if (!isTesting) form.handleSubmit();
            }}
            className="items-center justify-center py-3 px-8 border border-emerald-500 bg-emerald-500 rounded-full"
          >
            {isTesting ? (
              <Spinner color="rgb(41, 41, 41)" />
            ) : (
              <Text className="text-primary-800 font-bold text-lg">
                {t("app.settings.integrations.recommender.testAndSaveAction")}
              </Text>
            )}
          </FadeOutScaleDown>
          {isConnected && !isDirty && (
            <FadeOutScaleDown
              onPress={handleRemove}
              className="items-center justify-center py-3 px-8 border border-red-500 bg-red-500 rounded-full"
            >
              <Text className="text-primary-800 font-bold text-lg">
                {t("app.shared.delete")}
              </Text>
            </FadeOutScaleDown>
          )}
        </HStack>

        {isConnected && (
          <>
            {status?.paused && (
              <SettingsNotice
                message={t(
                  "app.settings.integrations.recommender.pausedNotice",
                )}
              />
            )}
            {!!status?.slskd_error && (
              <SettingsNotice
                message={t(
                  "app.settings.integrations.recommender.slskdNotice",
                  { error: status.slskd_error },
                )}
              />
            )}
            {status?.navidrome === false && (
              <SettingsNotice
                message={t(
                  "app.settings.integrations.recommender.navidromeNotice",
                )}
              />
            )}
            {report && (
              <SettingsNotice
                tone={report.problem ? "warning" : "info"}
                message={[
                  t("app.settings.integrations.recommender.lastOrder", {
                    picked: report.picked,
                    downloaded: report.downloaded,
                    pending: report.pending,
                  }),
                  report.problem,
                ]
                  .filter(Boolean)
                  .join("\n")}
              />
            )}
            <RecommenderSettings />
            <SettingsSectionTitle
              title={t("app.settings.integrations.recommender.playlistsTitle")}
            />
            {linkedIds.length === 0 && (
              <Text className="text-primary-100 text-sm">
                {t("app.settings.integrations.recommender.playlistsEmpty")}
              </Text>
            )}
            {linkedIds.map((id) => (
              <SettingsToggleRow
                key={id}
                label={
                  playlists?.find((playlist) => playlist.id === id)?.name ??
                  (playlists
                    ? t("app.settings.integrations.recommender.unknownPlaylist")
                    : "…")
                }
                description={t(
                  "app.settings.integrations.recommender.playlistDescription",
                )}
                value
                onToggle={() => unlinkPlaylist(id)}
              />
            ))}
          </>
        )}
      </VStack>
    </SettingsScreenScaffold>
  );
}
