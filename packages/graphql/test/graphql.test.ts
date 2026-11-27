import { afterEach, describe, expect, test } from "bun:test";
import {
  DataLoader,
  GRAPHQL_RESPONSE_MEDIA_TYPE,
  GRAPHQL_SPEC_EDITION,
  createAphrodyGraphQLSchema,
  createGraphQLClient,
  createGraphQLServer,
  graphqlDocument,
} from "../src/index.ts";

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length) stops.pop()!();
});

describe("@aphrody/graphql — September 2026 Edition + GraphQL-over-HTTP", () => {
  test("executes typed queries, mutations, GET caching, APQ, batching, SDL, and SSE subscriptions", async () => {
    const schema = createAphrodyGraphQLSchema({
      version: "2026.11.0",
      runtime: "bun/1.4.6",
      listModules: () => [
        {
          id: "design",
          category: "ui",
          path: "design",
          summary: "DesignEngine",
        },
        { id: "os", category: "os", path: "os", summary: "POSIX Shell" },
      ],
      listMcpTools: () => [
        { name: "design_resolve_theme", title: "Resolve Theme" },
      ],
    });

    const srv = createGraphQLServer({ schema, tracing: true, maxDepth: 6 });
    stops.push(() => srv.stop());

    const client = createGraphQLClient({
      endpoint: srv.url,
      persistedQueries: true,
    });

    const specQuery = graphqlDocument<{
      health: boolean;
      spec: { edition: string; version: string };
      modules: { id: string }[];
    }>(
      `query GetSpec($cat: String) { health spec { edition version } modules(category: $cat) { id } }`,
    );

    // 1. Typed query with APQ handshake (miss -> register -> hit)
    const first = await client.query(specQuery, { variables: { cat: "ui" } });
    expect(first.health).toBe(true);
    expect(first.spec.edition).toBe(GRAPHQL_SPEC_EDITION);
    expect(first.modules).toEqual([{ id: "design" }]);

    // Second call hits APQ cache directly
    const second = await client.query(specQuery, { variables: { cat: "os" } });
    expect(second.modules).toEqual([{ id: "os" }]);

    // 2. Typed mutation over POST
    const echo = await client.mutate<{
      echo: { message: string; timestamp: string };
    }>(
      `mutation Echo($msg: String!) { echo(message: $msg) { message timestamp } }`,
      { variables: { msg: "hello-aphrody" } },
    );
    expect(echo.echo.message).toBe("hello-aphrody");

    // 3. GraphQL-over-HTTP spec enforcement: GET mutation -> 405, bad query -> 400, media type -> application/graphql-response+json
    const getMut = await fetch(
      `${srv.url}?query=${encodeURIComponent('mutation { echo(message: "x") { message } }')}`,
      {
        headers: { accept: GRAPHQL_RESPONSE_MEDIA_TYPE },
      },
    );
    expect(getMut.status).toBe(405);
    expect(getMut.headers.get("allow")).toBe("POST");

    const badParse = await fetch(srv.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: GRAPHQL_RESPONSE_MEDIA_TYPE,
      },
      body: JSON.stringify({ query: "query { unclosed" }),
    });
    expect(badParse.status).toBe(400);
    expect(badParse.headers.get("content-type")).toContain(
      GRAPHQL_RESPONSE_MEDIA_TYPE,
    );

    const wrongCt = await fetch(srv.url, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hi",
    });
    expect(wrongCt.status).toBe(415);

    // 4. SDL export
    const sdlRes = await fetch(`${srv.url}?sdl`);
    expect(sdlRes.status).toBe(200);
    expect(await sdlRes.text()).toContain("type GraphQLSpecInfo");

    // 5. Batch execution
    const batch = await client.batch([
      { query: "{ health }" },
      { query: "{ mcpTools { name } }" },
    ]);
    expect(batch.length).toBe(2);
    expect(batch[0]?.data?.health).toBe(true);

    // 6. GraphQL-over-SSE subscription stream
    const ticks: number[] = [];
    for await (const frame of client.subscribe<{ ticks: { seq: number } }>(
      `subscription { ticks(count: 3) { seq } }`,
    )) {
      if (frame.data?.ticks.seq) ticks.push(frame.data.ticks.seq);
    }
    expect(ticks).toEqual([1, 2, 3]);
  });

  test("DataLoader batches concurrent keys in a single microtask and deduplicates cached loads", async () => {
    let calls = 0;
    const loader = new DataLoader<string, string>(async (keys) => {
      calls++;
      return keys.map((k) => `val:${k}`);
    });
    const [a, b, a2] = await Promise.all([
      loader.load("a"),
      loader.load("b"),
      loader.load("a"),
    ]);
    expect([a, b, a2]).toEqual(["val:a", "val:b", "val:a"]);
    expect(calls).toBe(1);
  });
});
