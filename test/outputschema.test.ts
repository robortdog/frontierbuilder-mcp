import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../src/server";

/** Every object node in a JSON schema, with its path. */
function objectNodes(schema: unknown, path = "$"): { path: string; node: Record<string, unknown> }[] {
  if (!schema || typeof schema !== "object") return [];
  if (Array.isArray(schema)) return schema.flatMap((x, i) => objectNodes(x, `${path}[${i}]`));
  const node = schema as Record<string, unknown>;
  const own = node.type === "object" || "properties" in node ? [{ path, node }] : [];
  return [...own, ...Object.entries(node).flatMap(([k, v]) => objectNodes(v, `${path}.${k}`))];
}

// A client that cached an older tools/list validates new replies against the old outputSchema.
// additionalProperties:false there turns every added field into a client-side error, so it must never be false.
describe("outputSchema allows extra properties (backward-compatible additions)", () => {
  let client: Client;
  beforeAll(async () => {
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await createServer("http://127.0.0.1:9/r.json", undefined, "http://127.0.0.1:9/s.json", "http://127.0.0.1:9/d.json").connect(st);
    client = new Client({ name: "schema-test", version: "0.0.0" });
    await client.connect(ct);
  });
  afterAll(async () => void (await client.close()));

  it("no object in any tool's outputSchema sets additionalProperties:false", async () => {
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThanOrEqual(8);
    for (const t of tools) {
      expect(t.outputSchema, t.name).toBeTruthy();
      const nodes = objectNodes(t.outputSchema);
      expect(nodes.length, t.name).toBeGreaterThan(0);
      const closed = nodes.filter(({ node }) => node.additionalProperties === false).map(({ path }) => `${t.name} ${path}`);
      expect(closed).toEqual([]);
    }
  });
});
