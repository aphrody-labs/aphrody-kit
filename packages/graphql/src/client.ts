/**
 * GraphQL-over-HTTP compliant client for Bun, browsers, and Cloudflare Workers.
 * Supports typed queries/mutations, GET query caching, APQ (SHA-256), batching, and SSE subscriptions.
 */

import {
  GRAPHQL_LEGACY_JSON_MEDIA_TYPE,
  GRAPHQL_RESPONSE_MEDIA_TYPE,
  GRAPHQL_SSE_MEDIA_TYPE,
  type GraphQLCallOptions,
  type GraphQLClientOptions,
  type GraphQLFormattedError,
  type GraphQLRequest,
  type GraphQLResponse,
  type GraphQLVariables,
  type TypedDocumentString,
} from "./types.ts";

export class GraphQLClientError extends Error {
  readonly status: number;
  readonly errors: readonly GraphQLFormattedError[];
  readonly response?: GraphQLResponse<unknown>;

  constructor(
    message: string,
    status: number,
    errors: readonly GraphQLFormattedError[] = [],
    response?: GraphQLResponse<unknown>,
  ) {
    super(message);
    this.name = "GraphQLClientError";
    this.status = status;
    this.errors = errors;
    this.response = response;
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export class GraphQLClient {
  readonly #endpoint: string;
  readonly #headersOption?: GraphQLClientOptions["headers"];
  readonly #fetcher: typeof fetch;
  readonly #timeoutMs: number;
  readonly #preferGetForQueries: boolean;
  readonly #persistedQueries: boolean;
  readonly #acceptHeader: string;

  constructor(options: GraphQLClientOptions) {
    this.#endpoint = options.endpoint;
    this.#headersOption = options.headers;
    this.#fetcher = options.fetcher ?? fetch;
    this.#timeoutMs = options.timeoutMs ?? 15_000;
    this.#preferGetForQueries = options.preferGetForQueries ?? false;
    this.#persistedQueries = options.persistedQueries ?? false;
    this.#acceptHeader =
      options.useGraphQLResponseMediaType === false
        ? GRAPHQL_LEGACY_JSON_MEDIA_TYPE
        : `${GRAPHQL_RESPONSE_MEDIA_TYPE}; charset=utf-8, ${GRAPHQL_LEGACY_JSON_MEDIA_TYPE}; charset=utf-8`;
  }

  async #resolveHeaders(
    extra?: Record<string, string>,
    acceptOverride?: string,
  ): Promise<Headers> {
    const base =
      typeof this.#headersOption === "function"
        ? await this.#headersOption()
        : (this.#headersOption ?? {});
    const headers = new Headers({
      accept: acceptOverride ?? this.#acceptHeader,
      ...base,
      ...(extra ?? {}),
    });
    return headers;
  }

  async #executeHttp<TData>(
    payload: GraphQLRequest,
    method: "POST" | "GET",
    extraHeaders?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<{ status: number; body: GraphQLResponse<TData> }> {
    const headers = await this.#resolveHeaders(extraHeaders);
    const mergedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(this.#timeoutMs)])
      : AbortSignal.timeout(this.#timeoutMs);

    let url = this.#endpoint;
    let init: RequestInit;
    if (method === "GET") {
      const u = new URL(this.#endpoint);
      if (payload.query) u.searchParams.set("query", payload.query);
      if (payload.operationName)
        u.searchParams.set("operationName", payload.operationName);
      if (payload.variables && Object.keys(payload.variables).length > 0) {
        u.searchParams.set("variables", JSON.stringify(payload.variables));
      }
      if (payload.extensions) {
        u.searchParams.set("extensions", JSON.stringify(payload.extensions));
      }
      url = u.toString();
      init = { method: "GET", headers, signal: mergedSignal };
    } else {
      headers.set("content-type", "application/json; charset=utf-8");
      init = {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: mergedSignal,
      };
    }

    const res = await this.#fetcher(url, init);
    const text = await res.text();
    let parsed: GraphQLResponse<TData>;
    try {
      parsed = JSON.parse(text) as GraphQLResponse<TData>;
    } catch {
      throw new GraphQLClientError(
        `Non-JSON GraphQL response (HTTP ${res.status}): ${text.slice(0, 200)}`,
        res.status,
      );
    }
    return { status: res.status, body: parsed };
  }

  /** Execute a GraphQL operation and return the full `{ data, errors, extensions }` envelope. */
  async raw<
    TData = Record<string, unknown>,
    TVars extends GraphQLVariables = GraphQLVariables,
  >(
    document: TypedDocumentString<TData, TVars> | string,
    options: GraphQLCallOptions<TVars> = {},
  ): Promise<GraphQLResponse<TData>> {
    const isMutation = /^\s*mutation\b/.test(document);
    const method: "POST" | "GET" =
      options.method ??
      (this.#preferGetForQueries && !isMutation ? "GET" : "POST");

    if (this.#persistedQueries && !options.extensions?.persistedQuery) {
      const sha256Hash = await sha256Hex(document);
      const apqPayload: GraphQLRequest<TVars> = {
        ...(options.operationName
          ? { operationName: options.operationName }
          : {}),
        ...(options.variables ? { variables: options.variables } : {}),
        extensions: {
          ...(options.extensions ?? {}),
          persistedQuery: { version: 1, sha256Hash },
        },
      };
      const first = await this.#executeHttp<TData>(
        apqPayload,
        method,
        options.headers,
        options.signal,
      );
      const missed = first.body.errors?.some(
        (e) =>
          e.extensions?.code === "PERSISTED_QUERY_NOT_FOUND" ||
          e.message.includes("PersistedQueryNotFound"),
      );
      if (!missed) return first.body;
      const retryPayload: GraphQLRequest<TVars> = {
        query: document,
        ...apqPayload,
      };
      const second = await this.#executeHttp<TData>(
        retryPayload,
        "POST",
        options.headers,
        options.signal,
      );
      return second.body;
    }

    const payload: GraphQLRequest<TVars> = {
      query: document,
      ...(options.operationName
        ? { operationName: options.operationName }
        : {}),
      ...(options.variables ? { variables: options.variables } : {}),
      ...(options.extensions ? { extensions: options.extensions } : {}),
    };
    const { body } = await this.#executeHttp<TData>(
      payload,
      method,
      options.headers,
      options.signal,
    );
    return body;
  }

  /** Execute a query and return `data` (throws `GraphQLClientError` on errors or missing data). */
  async query<
    TData = Record<string, unknown>,
    TVars extends GraphQLVariables = GraphQLVariables,
  >(
    document: TypedDocumentString<TData, TVars> | string,
    options: GraphQLCallOptions<TVars> = {},
  ): Promise<TData> {
    const res = await this.raw<TData, TVars>(document, options);
    if (res.errors && res.errors.length > 0) {
      throw new GraphQLClientError(
        res.errors.map((e) => e.message).join("; "),
        200,
        res.errors,
        res as GraphQLResponse<unknown>,
      );
    }
    if (res.data === undefined || res.data === null) {
      throw new GraphQLClientError(
        "GraphQL response contained no data",
        200,
        [],
        res as GraphQLResponse<unknown>,
      );
    }
    return res.data;
  }

  /** Execute a mutation over `POST` and return `data`. */
  async mutate<
    TData = Record<string, unknown>,
    TVars extends GraphQLVariables = GraphQLVariables,
  >(
    document: TypedDocumentString<TData, TVars> | string,
    options: Omit<GraphQLCallOptions<TVars>, "method"> = {},
  ): Promise<TData> {
    return this.query<TData, TVars>(document, { ...options, method: "POST" });
  }

  /** Execute an array of GraphQL operations in a single HTTP POST batch. */
  async batch<TData = Record<string, unknown>>(
    requests: readonly GraphQLRequest[],
    extraHeaders?: Record<string, string>,
  ): Promise<readonly GraphQLResponse<TData>[]> {
    const headers = await this.#resolveHeaders(extraHeaders);
    headers.set("content-type", "application/json; charset=utf-8");
    const res = await this.#fetcher(this.#endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(requests),
      signal: AbortSignal.timeout(this.#timeoutMs),
    });
    const parsed = (await res.json()) as GraphQLResponse<TData>[];
    if (!Array.isArray(parsed)) {
      throw new GraphQLClientError(
        `Expected batch JSON array response (HTTP ${res.status})`,
        res.status,
      );
    }
    return parsed;
  }

  /** Stream GraphQL subscriptions over Server-Sent Events (GraphQL-over-SSE). */
  async *subscribe<
    TData = Record<string, unknown>,
    TVars extends GraphQLVariables = GraphQLVariables,
  >(
    document: TypedDocumentString<TData, TVars> | string,
    options: Omit<GraphQLCallOptions<TVars>, "method"> = {},
  ): AsyncGenerator<GraphQLResponse<TData>, void, void> {
    const headers = await this.#resolveHeaders(
      options.headers,
      GRAPHQL_SSE_MEDIA_TYPE,
    );
    headers.set("content-type", "application/json; charset=utf-8");
    const res = await this.#fetcher(this.#endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: document,
        ...(options.operationName
          ? { operationName: options.operationName }
          : {}),
        ...(options.variables ? { variables: options.variables } : {}),
      }),
      signal: options.signal,
    });
    if (!res.ok || !res.body) {
      throw new GraphQLClientError(
        `GraphQL SSE subscription failed (HTTP ${res.status})`,
        res.status,
      );
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let currentEvent = "next";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep = buffer.indexOf("\n\n");
        while (sep >= 0) {
          const block = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          let dataLine = "";
          currentEvent = "next";
          for (const line of block.split(/\r?\n/)) {
            if (line.startsWith("event:")) currentEvent = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
          }
          if (currentEvent === "complete") return;
          if (dataLine) {
            yield JSON.parse(dataLine) as GraphQLResponse<TData>;
          }
          sep = buffer.indexOf("\n\n");
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}

export function createGraphQLClient(
  options: GraphQLClientOptions,
): GraphQLClient {
  return new GraphQLClient(options);
}
