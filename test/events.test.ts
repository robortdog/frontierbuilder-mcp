import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { EVENT_PATH, handleEvent, parseEvent } from "../src/events";
import type { DataPointWriter } from "../src/counter";

const sink = () => {
  const points: { blobs?: string[]; doubles?: number[]; indexes?: string[] }[] = [];
  const ds: DataPointWriter = { writeDataPoint: (p) => void points.push(p) };
  return { ds, points };
};
const req = (body: string, headers: Record<string, string> = {}) =>
  new Request(`https://mcp.frontierbuilder.ai${EVENT_PATH}`, { method: "POST", body, headers: { "content-type": "text/plain;charset=UTF-8", ...headers } });

describe("parseEvent", () => {
  it("accepts only our two events and fixed detail labels", () => {
    expect(parseEvent('{"e":"check_search","s":"form"}')).toEqual({ tool: "site_check_search", detail: "form" });
    expect(parseEvent('{"e":"download","f":"state-json"}')).toEqual({ tool: "site_download", detail: "state-json" });
    expect(parseEvent('{"e":"download","f":"https://evil.example/x?token=1"}')).toEqual({ tool: "site_download", detail: "other" });
    expect(parseEvent('{"e":"check_search","s":"my secret query"}')).toEqual({ tool: "site_check_search", detail: "other" });
    expect(parseEvent('{"e":"pageview"}')).toBeNull();
    expect(parseEvent("not json")).toBeNull();
    expect(parseEvent(`{"e":"download","f":"${"x".repeat(300)}"}`)).toBeNull();
  });
});

describe("handleEvent", () => {
  it("writes one point with fixed labels only; real only from the live site's origin", async () => {
    const { ds, points } = sink();
    const res = await handleEvent(req('{"e":"check_search","s":"form","q":"https://secret.example/mcp?token=abc"}', { origin: "https://frontierbuilder.ai", "user-agent": "Mozilla/5.0 AppleWebKit" }), ds);
    expect(res.status).toBe(204);
    expect(points).toEqual([{ blobs: ["site_check_search", "ok", "real", "site", "form", "browser"], doubles: [1], indexes: ["site_check_search"] }]);
    expect(JSON.stringify(points)).not.toContain("secret");
    await handleEvent(req('{"e":"download","f":"servers-csv"}', { origin: "https://robortdog-x.frontierbuilder-site.pages.dev" }), ds);
    expect(points[1].blobs?.slice(0, 5)).toEqual(["site_download", "ok", "test", "site", "servers-csv"]);
    await handleEvent(req("garbage", { origin: "https://frontierbuilder.ai" }), ds);
    expect(points.length).toBe(2);
  });

  it("is routed by the Worker for POST /event with CORS, and never errors without a dataset", async () => {
    const res = await worker.fetch(req('{"e":"download","f":"state-json"}', { origin: "https://frontierbuilder.ai" }), {} as never);
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const get = await worker.fetch(new Request(`https://mcp.frontierbuilder.ai${EVENT_PATH}`), {} as never);
    expect(get.status).toBe(404);
  });
});
