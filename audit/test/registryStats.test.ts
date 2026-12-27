import { expect, it } from "vitest";
import { countRegistry } from "../src/registryStats.ts";

it("counts distinct latest names, including overlaps and neither", async () => {
  const urls: URL[] = [];
  const result = await countRegistry(true, async url => {
    urls.push(url);
    const servers = urls.length === 1
      ? [{ server: { name: "a", remotes: [{}] } }, { server: { name: "b", packages: [{}] } }]
      : [{ server: { name: "a" } }, { server: { name: "c", remotes: [{}], packages: [{}] } },
         { server: { name: "d", packages: [] } }];
    return { servers, metadata: { count: servers.length, nextCursor: urls.length === 1 ? "a+/:" : undefined } };
  });
  expect(urls[0].searchParams.get("version")).toBe("latest");
  expect(urls[0].searchParams.get("limit")).toBe("100");
  expect(urls[1].searchParams.get("cursor")).toBe("a+/:");
  expect(result).toEqual({ entries: 5, latestServers: 4, remote: 2, packages: 2, both: 1 });
});

it("counts every version in the unfiltered directory", async () => {
  const result = await countRegistry(false, async url => {
    expect(url.searchParams.has("version")).toBe(false);
    return { servers: [{ server: { name: "a" } }, { server: { name: "a" } }], metadata: { count: 2 } };
  });
  expect(result.entries).toBe(2);
});

it("rejects cursor loops and incomplete pages", async () => {
  await expect(countRegistry(true, async () => ({
    servers: [{ server: { name: "a" } }], metadata: { count: 1, nextCursor: "loop" },
  }))).rejects.toThrow("Repeated");
  await expect(countRegistry(true, async () => ({
    servers: [], metadata: { count: 1 },
  }))).rejects.toThrow("Invalid");
});
