const mockRequest = jest.fn();
jest.mock("axios", () => ({
  __esModule: true,
  default: {
    create: () => ({ request: (config: unknown) => mockRequest(config) }),
    isAxiosError: (error: object) => "response" in error,
  },
}));
jest.mock("@/services/errorReporting", () => ({ reportError: jest.fn() }));
const mockStore = { serverUrl: "http://service:8090/", apiKey: "key" };
jest.mock("@/stores/recommender", () => ({
  useRecommenderBase: { getState: () => mockStore },
}));

import {
  fetchSavedWaves,
  fetchWave,
  NotARecommenderError,
  orderWave,
  reorderWave,
  testConnection,
} from "@/services/recommender";

beforeEach(() => mockRequest.mockReset());

test("sends an order with the key in its header", async () => {
  mockRequest.mockResolvedValue({ data: { id: "p1", started: true } });
  await expect(orderWave({ limit: 15 })).resolves.toEqual({
    id: "p1",
    started: true,
  });
  expect(mockRequest).toHaveBeenCalledWith({
    method: "POST",
    data: { limit: 15 },
    url: "/wave",
    baseURL: "http://service:8090/api/v1",
    headers: { "X-API-Key": "key" },
  });
  await fetchWave("p1");
  expect(mockRequest.mock.calls[1][0].url).toBe("/wave/p1");
});

test("a page that answers but is not the service fails the check", async () => {
  mockRequest.mockResolvedValue({ data: "<html>" });
  await expect(
    testConnection({ serverUrl: "http://other", apiKey: "k" }),
  ).rejects.toThrow(NotARecommenderError);
  expect(mockRequest.mock.calls[0][0].baseURL).toBe("http://other/api/v1");
});

test("a service that keeps one wave is asked about it by its old name", async () => {
  const unknown = Object.assign(new Error("404"), {
    response: { status: 404 },
  });
  const paths = () => mockRequest.mock.calls.map(([{ url }]) => url);
  mockRequest.mockRejectedValueOnce(unknown).mockResolvedValue({ data: {} });
  await reorderWave("p1", ["a"]);
  expect(paths()).toEqual(["/wave/p1/order", "/wave/request/order"]);

  await fetchSavedWaves();
  mockRequest.mockClear();
  mockRequest.mockRejectedValue(unknown);
  await expect(reorderWave("p1", ["a"])).rejects.toBe(unknown);
  expect(paths()).toEqual(["/wave/p1/order"]);
});
