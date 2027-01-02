import axios, { type AxiosRequestConfig } from "axios";
import { reportError } from "@/services/errorReporting";
import type {
  CatalogKind,
  CatalogResult,
  MyWaveState,
  PickSettings,
  PickSettingValue,
  Portion,
  PortionOrdered,
  RecommenderConfig,
  RecommenderStatus,
  SavedWaves,
  SingleDownload,
  SingleDownloads,
  WaveCatalog,
  WaveChanges,
  WaveInfo,
  WaveOrder,
} from "@/services/recommender/types";
import { useRecommenderBase } from "@/stores/recommender";

export class RecommenderNotConfiguredError extends Error {
  constructor() {
    super("The recommendation service is not configured");
    this.name = "RecommenderNotConfiguredError";
  }
}

export class NotARecommenderError extends Error {
  constructor() {
    super("Response does not look like the recommendation service");
    this.name = "NotARecommenderError";
  }
}

const recommenderApiInstance = axios.create({
  baseURL: "",
  headers: { "Content-Type": "application/json" },
  timeout: 15000,
});

type RequestOptions = Pick<AxiosRequestConfig, "method" | "data"> & {
  config?: RecommenderConfig;
  // Reported instead of the path, so ids in it don't split one issue into many.
  endpoint?: string;
  notFoundIsExpected?: boolean;
};

async function recommenderRequest<T>(
  path: string,
  {
    config,
    endpoint = path,
    notFoundIsExpected,
    ...axiosConfig
  }: RequestOptions = {},
): Promise<T> {
  const { serverUrl, apiKey } = config ?? useRecommenderBase.getState();
  if (!serverUrl) throw new RecommenderNotConfiguredError();
  try {
    const response = await recommenderApiInstance.request<T>({
      ...axiosConfig,
      url: path,
      baseURL: `${serverUrl.replace(/\/+$/, "")}/api/v1`,
      headers: { "X-API-Key": apiKey },
    });
    return response.data;
  } catch (error) {
    reportError(error, {
      area: "api",
      api: "recommender",
      endpoint,
      notFoundIsExpected,
      // The key is typed in by the user and can be replaced on the service at
      // any time, so a rejection is theirs to fix.
      unauthorizedIsExpected: true,
    });
    throw error;
  }
}

export async function testConnection(
  config: RecommenderConfig,
): Promise<RecommenderStatus> {
  const status = await recommenderRequest<RecommenderStatus>("/status", {
    config,
  });
  // Any web page answers 200 to a wrong address.
  if (status?.ok !== true) throw new NotARecommenderError();
  return status;
}

export const fetchStatus = () =>
  recommenderRequest<RecommenderStatus>("/status");

export const orderWave = (order: WaveOrder) =>
  recommenderRequest<PortionOrdered>("/wave", { method: "POST", data: order });

// Asks for more tracks in the requested wave, in the portion it already has.
export const extendWave = (
  portionId: string,
  order: Pick<WaveOrder, "about" | "ahead" | "request"> = {},
) =>
  recommenderRequest<PortionOrdered>(
    `/wave/${encodeURIComponent(portionId)}/more`,
    {
      method: "POST",
      data: order,
      endpoint: "/wave/:id/more",
      // A service older than 0.0.25 doesn't have it.
      notFoundIsExpected: true,
    },
  );

export const fetchWave = (portionId: string) =>
  recommenderRequest<Portion>(`/wave/${encodeURIComponent(portionId)}`, {
    endpoint: "/wave/:id",
    notFoundIsExpected: true,
  });

// The three below came with service 0.0.29.
export const fetchMyWave = () =>
  recommenderRequest<MyWaveState>("/wave/mine", { notFoundIsExpected: true });

export const fetchWaves = () =>
  recommenderRequest<WaveCatalog>("/waves", { notFoundIsExpected: true });

export const saveWave = (kind: string, changes: WaveChanges) =>
  recommenderRequest<WaveInfo>(`/waves/${encodeURIComponent(kind)}`, {
    method: "PUT",
    data: changes,
    endpoint: "/waves/:kind",
    notFoundIsExpected: true,
  });

// The ones below came with service 0.0.30.
export const searchCatalog = (query: string, kind: CatalogKind) =>
  recommenderRequest<CatalogResult>(
    `/search?kind=${kind}&q=${encodeURIComponent(query)}`,
    { endpoint: "/search", notFoundIsExpected: true },
  );

export const fetchDownloads = () =>
  recommenderRequest<SingleDownloads>("/downloads", {
    notFoundIsExpected: true,
  });

// Asked for twice, a track is still downloaded once.
export const orderDownload = (artist: string, title: string) =>
  recommenderRequest<{ item: SingleDownload; started: boolean }>("/downloads", {
    method: "POST",
    data: { artist, title },
  });

// The two below came with service 0.0.38.
export const fetchSettings = () =>
  recommenderRequest<PickSettings>("/settings", { notFoundIsExpected: true });

export const changeSettings = (values: Record<string, PickSettingValue>) =>
  recommenderRequest<PickSettings>("/settings", {
    method: "PATCH",
    data: values,
  });

let keepsWaves = false;

// The two below came with service 0.0.37.
export async function fetchSavedWaves(): Promise<SavedWaves> {
  const saved = await recommenderRequest<SavedWaves>("/wave/list", {
    notFoundIsExpected: true,
  });
  keepsWaves = true;
  return saved;
}

export const forgetWave = (portionId: string) =>
  recommenderRequest<{ removed: boolean }>(
    `/wave/${encodeURIComponent(portionId)}`,
    { method: "DELETE", endpoint: "/wave/:id" },
  );

// "mine", or the id of a requested wave.
export type ServedWave = string;

// A service before 0.0.37 knows the only requested wave it has as "request".
async function toServedWave<T>(
  wave: ServedWave,
  send: (wave: string) => Promise<T>,
): Promise<T> {
  try {
    return await send(encodeURIComponent(wave));
  } catch (error) {
    const isUnknown =
      axios.isAxiosError(error) && error.response?.status === 404;
    if (wave === "mine" || keepsWaves || !isUnknown) throw error;
    return send("request");
  }
}

// The two below came with service 0.0.35.
export const reorderWave = (wave: ServedWave, songIds: string[]) =>
  toServedWave(wave, (name) =>
    recommenderRequest<{ changed: boolean }>(`/wave/${name}/order`, {
      method: "PUT",
      data: { navidrome_ids: songIds },
      endpoint: "/wave/:kind/order",
      notFoundIsExpected: true,
    }),
  );

export const removeWaveTrack = (wave: ServedWave, songId: string) =>
  toServedWave(wave, (name) =>
    recommenderRequest<{ removed: boolean }>(
      `/wave/${name}/tracks/${encodeURIComponent(songId)}`,
      {
        method: "DELETE",
        endpoint: "/wave/:kind/tracks/:id",
        notFoundIsExpected: true,
      },
    ),
  );
