const mockRequest = jest.fn();
jest.mock("axios", () => ({
  __esModule: true,
  default: {
    create: () => ({ request: (config: unknown) => mockRequest(config) }),
  },
}));
jest.mock("@/services/errorReporting", () => ({ reportError: jest.fn() }));
const mockStore = { serverUrl: "http://service:8090/", apiKey: "key" };
jest.mock("@/stores/recommender", () => ({
  useRecommenderBase: { getState: () => mockStore },
}));

import {
  fetchWave,
  NotARecommenderError,
  orderWave,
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
