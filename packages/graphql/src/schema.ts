/**
 * Reusable Aphrody Labs GraphQL schema builder (September 2026 Edition).
 */

import {
  GraphQLBoolean,
  GraphQLInt,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLSchema,
  GraphQLString,
} from "graphql";
import {
  GRAPHQL_HTTP_SPEC_URL,
  GRAPHQL_SPEC_EDITION,
  GRAPHQL_SPEC_URL,
} from "./types.ts";

export interface AphrodyGraphQLModuleInfo {
  readonly id: string;
  readonly category: string;
  readonly path: string;
  readonly summary: string;
}

export interface AphrodyGraphQLAdapters {
  readonly version: string;
  readonly runtime: string;
  readonly listModules?: () => readonly AphrodyGraphQLModuleInfo[];
  readonly listMcpTools?: () => readonly {
    name: string;
    title?: string;
    description?: string;
  }[];
  readonly doctorStatus?: () => {
    ok: boolean;
    runtime: string;
    checks: readonly { domain: string; ok: boolean; detail: string }[];
  };
  readonly pingEvents?: () => AsyncGenerator<
    { seq: number; timestamp: string },
    void,
    void
  >;
}

const SpecInfoType = new GraphQLObjectType({
  name: "GraphQLSpecInfo",
  fields: {
    edition: { type: new GraphQLNonNull(GraphQLString) },
    specUrl: { type: new GraphQLNonNull(GraphQLString) },
    httpSpecUrl: { type: new GraphQLNonNull(GraphQLString) },
    runtime: { type: new GraphQLNonNull(GraphQLString) },
    version: { type: new GraphQLNonNull(GraphQLString) },
  },
});

const ModuleInfoType = new GraphQLObjectType({
  name: "AphrodyModule",
  fields: {
    id: { type: new GraphQLNonNull(GraphQLString) },
    category: { type: new GraphQLNonNull(GraphQLString) },
    path: { type: new GraphQLNonNull(GraphQLString) },
    summary: { type: new GraphQLNonNull(GraphQLString) },
  },
});

const McpToolInfoType = new GraphQLObjectType({
  name: "McpToolInfo",
  fields: {
    name: { type: new GraphQLNonNull(GraphQLString) },
    title: { type: GraphQLString },
    description: { type: GraphQLString },
  },
});

const DoctorCheckType = new GraphQLObjectType({
  name: "DoctorCheck",
  fields: {
    domain: { type: new GraphQLNonNull(GraphQLString) },
    ok: { type: new GraphQLNonNull(GraphQLBoolean) },
    detail: { type: new GraphQLNonNull(GraphQLString) },
  },
});

const DoctorReportType = new GraphQLObjectType({
  name: "DoctorReport",
  fields: {
    ok: { type: new GraphQLNonNull(GraphQLBoolean) },
    runtime: { type: new GraphQLNonNull(GraphQLString) },
    checks: {
      type: new GraphQLNonNull(
        new GraphQLList(new GraphQLNonNull(DoctorCheckType)),
      ),
    },
  },
});

const EchoPayloadType = new GraphQLObjectType({
  name: "EchoPayload",
  fields: {
    message: { type: new GraphQLNonNull(GraphQLString) },
    timestamp: { type: new GraphQLNonNull(GraphQLString) },
  },
});

const TickEventType = new GraphQLObjectType({
  name: "TickEvent",
  fields: {
    seq: { type: new GraphQLNonNull(GraphQLInt) },
    timestamp: { type: new GraphQLNonNull(GraphQLString) },
  },
});

export function createAphrodyGraphQLSchema(
  adapters: AphrodyGraphQLAdapters,
): GraphQLSchema {
  const query = new GraphQLObjectType({
    name: "Query",
    fields: {
      health: {
        type: new GraphQLNonNull(GraphQLBoolean),
        resolve: () => true,
      },
      spec: {
        type: new GraphQLNonNull(SpecInfoType),
        resolve: () => ({
          edition: GRAPHQL_SPEC_EDITION,
          specUrl: GRAPHQL_SPEC_URL,
          httpSpecUrl: GRAPHQL_HTTP_SPEC_URL,
          runtime: adapters.runtime,
          version: adapters.version,
        }),
      },
      modules: {
        type: new GraphQLNonNull(
          new GraphQLList(new GraphQLNonNull(ModuleInfoType)),
        ),
        args: { category: { type: GraphQLString } },
        resolve: (_root, args: { category?: string }) => {
          const all = adapters.listModules?.() ?? [];
          return args.category
            ? all.filter((m) => m.category === args.category)
            : all;
        },
      },
      mcpTools: {
        type: new GraphQLNonNull(
          new GraphQLList(new GraphQLNonNull(McpToolInfoType)),
        ),
        resolve: () => adapters.listMcpTools?.() ?? [],
      },
      doctor: {
        type: new GraphQLNonNull(DoctorReportType),
        resolve: () =>
          adapters.doctorStatus?.() ?? {
            ok: true,
            runtime: adapters.runtime,
            checks: [],
          },
      },
    },
  });

  const mutation = new GraphQLObjectType({
    name: "Mutation",
    fields: {
      echo: {
        type: new GraphQLNonNull(EchoPayloadType),
        args: { message: { type: new GraphQLNonNull(GraphQLString) } },
        resolve: (_root, args: { message: string }) => ({
          message: args.message,
          timestamp: new Date().toISOString(),
        }),
      },
    },
  });

  const subscription = new GraphQLObjectType({
    name: "Subscription",
    fields: {
      ticks: {
        type: new GraphQLNonNull(TickEventType),
        args: { count: { type: GraphQLInt } },
        subscribe: async function* (_root, args: { count?: number }) {
          if (adapters.pingEvents) {
            for await (const ev of adapters.pingEvents()) yield { ticks: ev };
            return;
          }
          const total = Math.max(1, Math.min(20, args.count ?? 3));
          for (let seq = 1; seq <= total; seq++) {
            yield { ticks: { seq, timestamp: new Date().toISOString() } };
          }
        },
      },
    },
  });

  return new GraphQLSchema({ query, mutation, subscription });
}
