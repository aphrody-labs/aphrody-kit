/**
 * GraphQL September 2026 + GraphQL-over-HTTP compliant Fetch handler & Bun.serve server.
 * Works identically on Bun.serve, Cloudflare Workers, and any Web Standards Fetch runtime.
 */

import {
  GraphQLError,
  execute,
  getOperationAST,
  parse,
  printSchema,
  specifiedRules,
  subscribe,
  validate,
  type DocumentNode,
  type ExecutionResult,
  type FieldNode,
  type FragmentDefinitionNode,
  type SelectionSetNode,
  type ValidationRule,
} from "graphql";
import {
  GRAPHQL_LEGACY_JSON_MEDIA_TYPE,
  GRAPHQL_RESPONSE_MEDIA_TYPE,
  GRAPHQL_SSE_MEDIA_TYPE,
  type GraphQLRequest,
  type GraphQLResponse,
  type GraphQLServerOptions,
} from "./types.ts";

function negotiateMediaType(acceptHeader: string | null): {
  mediaType:
    | typeof GRAPHQL_RESPONSE_MEDIA_TYPE
    | typeof GRAPHQL_LEGACY_JSON_MEDIA_TYPE
    | typeof GRAPHQL_SSE_MEDIA_TYPE;
  useGraphQLResponseStatus: boolean;
} {
  const accept = (acceptHeader ?? "*/*").toLowerCase();
  if (accept.includes(GRAPHQL_SSE_MEDIA_TYPE) && !accept.includes("json")) {
    return {
      mediaType: GRAPHQL_SSE_MEDIA_TYPE,
      useGraphQLResponseStatus: true,
    };
  }
  if (accept.includes(GRAPHQL_RESPONSE_MEDIA_TYPE) || accept.includes("*/*")) {
    return {
      mediaType: GRAPHQL_RESPONSE_MEDIA_TYPE,
      useGraphQLResponseStatus: true,
    };
  }
  return {
    mediaType: GRAPHQL_LEGACY_JSON_MEDIA_TYPE,
    useGraphQLResponseStatus: false,
  };
}

function measureSelectionDepth(
  selectionSet: SelectionSetNode | undefined,
  fragments: ReadonlyMap<string, FragmentDefinitionNode>,
  depth: number,
  visited: Set<string>,
): number {
  if (!selectionSet || selectionSet.selections.length === 0) return depth;
  let max = depth;
  for (const sel of selectionSet.selections) {
    if (sel.kind === "Field") {
      if (sel.name.value.startsWith("__")) continue;
      const d = measureSelectionDepth(
        sel.selectionSet,
        fragments,
        depth + 1,
        visited,
      );
      if (d > max) max = d;
    } else if (sel.kind === "InlineFragment") {
      const d = measureSelectionDepth(
        sel.selectionSet,
        fragments,
        depth,
        visited,
      );
      if (d > max) max = d;
    } else if (sel.kind === "FragmentSpread") {
      const name = sel.name.value;
      if (visited.has(name)) continue;
      const frag = fragments.get(name);
      if (frag) {
        visited.add(name);
        const d = measureSelectionDepth(
          frag.selectionSet,
          fragments,
          depth,
          visited,
        );
        visited.delete(name);
        if (d > max) max = d;
      }
    }
  }
  return max;
}

function checkMaxDepth(
  document: DocumentNode,
  maxDepth: number,
): GraphQLError | null {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const def of document.definitions) {
    if (def.kind === "FragmentDefinition") fragments.set(def.name.value, def);
  }
  for (const def of document.definitions) {
    if (def.kind === "OperationDefinition") {
      const depth = measureSelectionDepth(
        def.selectionSet,
        fragments,
        0,
        new Set(),
      );
      if (depth > maxDepth) {
        return new GraphQLError(
          `Query depth ${depth} exceeds maximum allowed depth of ${maxDepth}`,
          {
            extensions: { code: "QUERY_DEPTH_EXCEEDED", depth, maxDepth },
          },
        );
      }
    }
  }
  return null;
}

const noIntrospectionRule: ValidationRule = (context) => ({
  Field(node: FieldNode) {
    if (node.name.value === "__schema" || node.name.value === "__type") {
      context.reportError(
        new GraphQLError("GraphQL introspection is disabled on this endpoint", {
          nodes: node,
          extensions: { code: "INTROSPECTION_DISABLED" },
        }),
      );
    }
  },
});

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function formatResult(
  result: ExecutionResult,
  tracingMs?: number,
): GraphQLResponse {
  const formatted: Record<string, unknown> = {};
  if (result.data !== undefined) formatted.data = result.data;
  if (result.errors && result.errors.length > 0) {
    formatted.errors = result.errors.map((e) => e.toJSON());
  }
  if (result.extensions || tracingMs !== undefined) {
    formatted.extensions = {
      ...(result.extensions ?? {}),
      ...(tracingMs !== undefined
        ? { tracing: { durationMs: Number(tracingMs.toFixed(3)) } }
        : {}),
    };
  }
  return formatted as GraphQLResponse;
}

function jsonResponse(
  payload: unknown,
  status: number,
  mediaType: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": `${mediaType}; charset=utf-8`,
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

export function createGraphQLHandler<TContext = unknown>(
  options: GraphQLServerOptions<TContext>,
) {
  const maxDepth = options.maxDepth ?? 12;
  const introspection = options.introspection ?? true;
  const exposeSdl = options.exposeSdl ?? true;
  const persistedEnabled = options.persistedQueries ?? true;
  const apqCache = new Map<string, string>();
  const validationRules: ValidationRule[] = [
    ...specifiedRules,
    ...(introspection ? [] : [noIntrospectionRule]),
    ...((options.extraValidationRules ?? []) as ValidationRule[]),
  ];

  async function executeSingle(
    req: Request,
    payload: GraphQLRequest,
    method: string,
    useGraphQLResponseStatus: boolean,
  ): Promise<{
    status: number;
    body: GraphQLResponse;
    extraHeaders?: Record<string, string>;
  }> {
    const started = performance.now();
    let queryText = payload.query;

    // Automatic Persisted Queries (APQ)
    const apq = payload.extensions?.persistedQuery;
    if (
      persistedEnabled &&
      apq &&
      apq.version === 1 &&
      typeof apq.sha256Hash === "string"
    ) {
      if (!queryText) {
        const cached = apqCache.get(apq.sha256Hash);
        if (!cached) {
          return {
            status: 200,
            body: {
              errors: [
                {
                  message: "PersistedQueryNotFound",
                  extensions: { code: "PERSISTED_QUERY_NOT_FOUND" },
                },
              ],
            },
          };
        }
        queryText = cached;
      } else {
        const computed = await sha256Hex(queryText);
        if (computed !== apq.sha256Hash) {
          return {
            status: useGraphQLResponseStatus ? 400 : 200,
            body: {
              errors: [
                {
                  message:
                    "Provided persisted query sha256Hash does not match query text",
                  extensions: { code: "PERSISTED_QUERY_HASH_MISMATCH" },
                },
              ],
            },
          };
        }
        if (apqCache.size > 1024) apqCache.clear();
        apqCache.set(apq.sha256Hash, queryText);
      }
    }

    if (!queryText || typeof queryText !== "string") {
      return {
        status: useGraphQLResponseStatus ? 400 : 200,
        body: {
          errors: [
            {
              message: "Missing required GraphQL `query` parameter",
              extensions: { code: "BAD_REQUEST" },
            },
          ],
        },
      };
    }

    let document: DocumentNode;
    try {
      document = parse(queryText);
    } catch (err) {
      const gqlErr =
        err instanceof GraphQLError ? err.toJSON() : { message: String(err) };
      return {
        status: useGraphQLResponseStatus ? 400 : 200,
        body: { errors: [gqlErr] },
      };
    }

    const op = getOperationAST(document, payload.operationName ?? undefined);
    if (!op) {
      return {
        status: useGraphQLResponseStatus ? 400 : 200,
        body: {
          errors: [
            {
              message: "Could not determine operation to execute",
              extensions: { code: "BAD_REQUEST" },
            },
          ],
        },
      };
    }

    // GraphQL-over-HTTP spec: mutations MUST NOT be executed over HTTP GET
    if (method === "GET" && op.operation !== "query") {
      return {
        status: 405,
        body: {
          errors: [
            {
              message: `Can only perform a ${op.operation} operation from a POST request`,
              extensions: { code: "METHOD_NOT_ALLOWED" },
            },
          ],
        },
        extraHeaders: { allow: "POST" },
      };
    }

    const depthError = checkMaxDepth(document, maxDepth);
    if (depthError) {
      return {
        status: useGraphQLResponseStatus ? 400 : 200,
        body: { errors: [depthError.toJSON()] },
      };
    }

    const validationErrors = validate(
      options.schema,
      document,
      validationRules,
    );
    if (validationErrors.length > 0) {
      return {
        status: useGraphQLResponseStatus ? 400 : 200,
        body: { errors: validationErrors.map((e) => e.toJSON()) },
      };
    }

    const contextValue = options.context
      ? await options.context(req)
      : undefined;
    const result = await execute({
      schema: options.schema,
      document,
      rootValue: options.rootValue,
      contextValue,
      variableValues: payload.variables ?? undefined,
      operationName: payload.operationName ?? undefined,
    });

    const durationMs = performance.now() - started;
    options.onExecute?.({
      operationName: payload.operationName ?? op.name?.value ?? null,
      operationType: op.operation,
      durationMs,
      errorCount: result.errors?.length ?? 0,
      document,
    });

    return {
      status: 200,
      body: formatResult(result, options.tracing ? durationMs : undefined),
    };
  }

  return async function handleGraphQLRequest(req: Request): Promise<Response> {
    const method = req.method.toUpperCase();
    const url = new URL(req.url);

    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          allow: "GET, POST, OPTIONS",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers":
            "content-type, accept, authorization, x-company-id",
        },
      });
    }

    if (
      method === "GET" &&
      exposeSdl &&
      (url.searchParams.has("sdl") || url.pathname.endsWith("/sdl"))
    ) {
      return new Response(`${printSchema(options.schema)}\n`, {
        status: 200,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "public, max-age=300, stale-while-revalidate=3600",
        },
      });
    }

    if (method !== "GET" && method !== "POST") {
      return jsonResponse(
        {
          errors: [{ message: "GraphQL only supports GET and POST requests" }],
        },
        405,
        GRAPHQL_RESPONSE_MEDIA_TYPE,
        { allow: "GET, POST" },
      );
    }

    const { mediaType, useGraphQLResponseStatus } = negotiateMediaType(
      req.headers.get("accept"),
    );

    let rawPayload: GraphQLRequest | GraphQLRequest[];
    if (method === "GET") {
      let variables: Record<string, unknown> | undefined;
      let extensions: GraphQLRequest["extensions"];
      const varsParam = url.searchParams.get("variables");
      const extParam = url.searchParams.get("extensions");
      try {
        if (varsParam)
          variables = JSON.parse(varsParam) as Record<string, unknown>;
        if (extParam)
          extensions = JSON.parse(extParam) as GraphQLRequest["extensions"];
      } catch {
        return jsonResponse(
          {
            errors: [
              {
                message:
                  "Invalid JSON in variables or extensions query parameter",
              },
            ],
          },
          useGraphQLResponseStatus ? 400 : 200,
          mediaType,
        );
      }
      rawPayload = {
        query: url.searchParams.get("query") ?? undefined,
        operationName: url.searchParams.get("operationName"),
        variables,
        extensions,
      };
    } else {
      const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
      if (!contentType.includes("application/json")) {
        return jsonResponse(
          { errors: [{ message: "Content-Type must be application/json" }] },
          415,
          mediaType,
        );
      }
      try {
        rawPayload = (await req.json()) as GraphQLRequest | GraphQLRequest[];
      } catch {
        return jsonResponse(
          { errors: [{ message: "Malformed JSON request body" }] },
          useGraphQLResponseStatus ? 400 : 200,
          mediaType,
        );
      }
    }

    // GraphQL-over-SSE Subscription Path
    if (
      !Array.isArray(rawPayload) &&
      mediaType === GRAPHQL_SSE_MEDIA_TYPE &&
      rawPayload.query
    ) {
      let document: DocumentNode;
      try {
        document = parse(rawPayload.query);
      } catch (err) {
        const msg =
          err instanceof GraphQLError ? err.toJSON() : { message: String(err) };
        return jsonResponse(
          { errors: [msg] },
          400,
          GRAPHQL_RESPONSE_MEDIA_TYPE,
        );
      }
      const op = getOperationAST(
        document,
        rawPayload.operationName ?? undefined,
      );
      if (op?.operation === "subscription") {
        const contextValue = options.context
          ? await options.context(req)
          : undefined;
        const subResult = await subscribe({
          schema: options.schema,
          document,
          rootValue: options.rootValue,
          contextValue,
          variableValues: rawPayload.variables ?? undefined,
          operationName: rawPayload.operationName ?? undefined,
        });
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            try {
              if (Symbol.asyncIterator in subResult) {
                for await (const item of subResult as AsyncIterableIterator<ExecutionResult>) {
                  controller.enqueue(
                    encoder.encode(
                      `event: next\ndata: ${JSON.stringify(formatResult(item))}\n\n`,
                    ),
                  );
                }
              } else {
                controller.enqueue(
                  encoder.encode(
                    `event: next\ndata: ${JSON.stringify(formatResult(subResult as ExecutionResult))}\n\n`,
                  ),
                );
              }
              controller.enqueue(encoder.encode("event: complete\ndata:\n\n"));
            } finally {
              controller.close();
            }
          },
        });
        return new Response(stream, {
          status: 200,
          headers: {
            "content-type": `${GRAPHQL_SSE_MEDIA_TYPE}; charset=utf-8`,
            "cache-control": "no-cache",
            connection: "keep-alive",
          },
        });
      }
    }

    // Batch requests
    if (Array.isArray(rawPayload)) {
      if (rawPayload.length === 0 || rawPayload.length > 32) {
        return jsonResponse(
          {
            errors: [
              { message: "Batch size must be between 1 and 32 operations" },
            ],
          },
          400,
          mediaType,
        );
      }
      const results = await Promise.all(
        rawPayload.map((item) =>
          executeSingle(req, item, method, useGraphQLResponseStatus),
        ),
      );
      return jsonResponse(
        results.map((r) => r.body),
        200,
        mediaType,
      );
    }

    const out = await executeSingle(
      req,
      rawPayload,
      method,
      useGraphQLResponseStatus,
    );
    return jsonResponse(out.body, out.status, mediaType, out.extraHeaders);
  };
}

export interface GraphQLBunServerOptions<
  TContext = unknown,
> extends GraphQLServerOptions<TContext> {
  readonly hostname?: string;
  readonly port?: number;
  readonly path?: string;
}

export function createGraphQLServer<TContext = unknown>(
  options: GraphQLBunServerOptions<TContext>,
) {
  const path = options.path ?? "/graphql";
  const host = options.hostname ?? "127.0.0.1";
  const handle = createGraphQLHandler(options);
  const server = Bun.serve({
    hostname: host,
    port: options.port ?? 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === path || url.pathname === `${path}/sdl`) {
        return handle(req);
      }
      if (url.pathname === "/health") {
        return Response.json({
          ok: true,
          service: "aphrody-graphql",
          endpoint: path,
        });
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  return {
    server,
    url: `http://${host}:${server.port}${path}`,
    stop: () => server.stop(true),
  };
}
