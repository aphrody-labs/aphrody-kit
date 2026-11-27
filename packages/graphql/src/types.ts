/**
 * GraphQL September 2026 Edition + GraphQL-over-HTTP wire & TypeScript types for Aphrody Labs.
 */

import type { DocumentNode, GraphQLSchema } from "graphql";

export const GRAPHQL_SPEC_EDITION = "September2026" as const;
export const GRAPHQL_SPEC_URL =
  "https://spec.graphql.org/September2026/" as const;
export const GRAPHQL_HTTP_SPEC_URL = "https://http-spec.graphql.org/" as const;

export const GRAPHQL_RESPONSE_MEDIA_TYPE =
  "application/graphql-response+json" as const;
export const GRAPHQL_LEGACY_JSON_MEDIA_TYPE = "application/json" as const;
export const GRAPHQL_SSE_MEDIA_TYPE = "text/event-stream" as const;

export type GraphQLMediaType =
  | typeof GRAPHQL_RESPONSE_MEDIA_TYPE
  | typeof GRAPHQL_LEGACY_JSON_MEDIA_TYPE
  | typeof GRAPHQL_SSE_MEDIA_TYPE;

export type GraphQLVariables = Record<string, unknown>;

export interface PersistedQueryExtension {
  readonly version: 1;
  readonly sha256Hash: string;
}

export interface GraphQLRequestExtensions {
  readonly persistedQuery?: PersistedQueryExtension;
  readonly [key: string]: unknown;
}

export interface GraphQLRequest<
  TVariables extends GraphQLVariables = GraphQLVariables,
> {
  readonly query?: string;
  readonly operationName?: string | null;
  readonly variables?: TVariables | null;
  readonly extensions?: GraphQLRequestExtensions;
}

export interface GraphQLSourceLocation {
  readonly line: number;
  readonly column: number;
}

export interface GraphQLFormattedError {
  readonly message: string;
  readonly locations?: readonly GraphQLSourceLocation[];
  readonly path?: readonly (string | number)[];
  readonly extensions?: Readonly<Record<string, unknown>>;
}

export interface GraphQLResponse<TData = Record<string, unknown>> {
  readonly data?: TData | null;
  readonly errors?: readonly GraphQLFormattedError[];
  readonly extensions?: Readonly<Record<string, unknown>>;
}

/**
 * Zero-runtime-overhead typed document string carrying compile-time Result & Variables generics.
 */
export type TypedDocumentString<
  TResult = Record<string, unknown>,
  TVariables extends GraphQLVariables = GraphQLVariables,
> = string & {
  readonly __resultType?: TResult;
  readonly __variablesType?: TVariables;
};

export function graphqlDocument<
  TResult = Record<string, unknown>,
  TVariables extends GraphQLVariables = GraphQLVariables,
>(source: string): TypedDocumentString<TResult, TVariables> {
  return source as TypedDocumentString<TResult, TVariables>;
}

export interface GraphQLClientOptions {
  readonly endpoint: string;
  readonly headers?:
    | Record<string, string>
    | (() => Record<string, string> | Promise<Record<string, string>>);
  readonly fetcher?: typeof fetch;
  readonly timeoutMs?: number;
  /** Prefer GET for queries when enabled (CDN/Edge cache friendly). */
  readonly preferGetForQueries?: boolean;
  /** Enable Automatic Persisted Queries (SHA-256) handshake. */
  readonly persistedQueries?: boolean;
  /** Prefer GraphQL-over-HTTP `application/graphql-response+json` media type (default true). */
  readonly useGraphQLResponseMediaType?: boolean;
}

export interface GraphQLCallOptions<
  TVariables extends GraphQLVariables = GraphQLVariables,
> {
  readonly variables?: TVariables;
  readonly operationName?: string;
  readonly headers?: Record<string, string>;
  readonly method?: "POST" | "GET";
  readonly signal?: AbortSignal;
  readonly extensions?: GraphQLRequestExtensions;
}

export interface GraphQLServerOptions<TContext = unknown> {
  readonly schema: GraphQLSchema;
  readonly context?: (req: Request) => TContext | Promise<TContext>;
  readonly rootValue?: unknown;
  /** Maximum selection-set nesting depth (default 12). */
  readonly maxDepth?: number;
  /** Enable schema introspection queries (`__schema`, `__type`). Default true. */
  readonly introspection?: boolean;
  /** Expose raw SDL on `GET /graphql?sdl`. Default true. */
  readonly exposeSdl?: boolean;
  /** Enable Automatic Persisted Queries in-memory cache. Default true. */
  readonly persistedQueries?: boolean;
  /** Include lightweight execution timing in `extensions.tracing`. Default false. */
  readonly tracing?: boolean;
  /** Optional custom validation rules appended to `specifiedRules`. */
  readonly extraValidationRules?: ReadonlyArray<(context: unknown) => unknown>;
  /** Optional hook to observe parsed documents / latency (e.g. OpenTelemetry). */
  readonly onExecute?: (info: {
    operationName?: string | null;
    operationType?: string;
    durationMs: number;
    errorCount: number;
    document?: DocumentNode;
  }) => void;
}
