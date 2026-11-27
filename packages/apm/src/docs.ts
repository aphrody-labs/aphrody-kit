// The `agentkit apm` command reference (the apm-usage skill's commands.md), rendered from the command tables: every
// command path, its arguments, summary, notes and options. packages/plugin/src/gen.ts writes it into the plugin.
import { APM } from "./cli.ts";
import { COMMON, type Cmd, type Option } from "./command.ts";

const flag = (name: string, o: Option) =>
  `${o.short ? `\`-${o.short}\`, ` : ""}\`--${name}${o.type === "string" ? ` ${o.arg ?? "VALUE"}` : ""}\``;
const cell = (s: string) => s.replaceAll("|", "\\|").replaceAll("\n", " ");

/** Every runnable command path under `c`, depth first, in table order. */
export function walk(c: Cmd, path = "agentkit apm"): [string, Cmd][] {
  const own: [string, Cmd][] =
    c.run && path !== "agentkit apm" ? [[path, c]] : [];
  return [
    ...own,
    ...Object.entries(c.sub ?? {}).flatMap(([n, s]) => walk(s, `${path} ${n}`)),
  ];
}

function section([path, c]: [string, Cmd]): string {
  const lines = [
    `### \`${path}${c.args ? ` ${c.args}` : ""}\``,
    "",
    `${c.summary}.`.replace(/\.\.$/, "."),
  ];
  if (c.aliases?.length)
    lines.push("", `Aliases: ${c.aliases.map((a) => `\`${a}\``).join(", ")}.`);
  if (c.notes) lines.push("", c.notes);
  const opts = Object.entries(c.options ?? {}).filter(([n]) => !(n in COMMON));
  if (opts.length)
    lines.push(
      "",
      "| Option | Description |",
      "| --- | --- |",
      ...opts.map(
        ([n, o]) =>
          `| ${flag(n, o)} | ${cell(o.help)}${o.multiple ? " (repeatable)" : ""} |`,
      ),
    );
  return lines.join("\n");
}

export function reference(root: Cmd = APM): string {
  const all = walk(root);
  const groups = Object.entries(root.sub ?? {}).map(
    ([n, c]) => [n, walk(c, `agentkit apm ${n}`)] as const,
  );
  return [
    "# `agentkit apm` command reference",
    "",
    "Generated from the command tables in `agentkit/packages/apm/src` (packages/apm/src/docs.ts); do not edit.",
    "Every command takes `-h`/`--help`.",
    "",
    root.summary,
    "",
    "| Command | Purpose |",
    "| --- | --- |",
    ...all.map(
      ([p, c]) =>
        `| \`${p}${c.args ? ` ${cell(c.args)}` : ""}\` | ${cell(c.summary)} |`,
    ),
    "",
    ...groups.flatMap(([n, list]) => [
      `## ${n}`,
      "",
      ...list.map(section).flatMap((s) => [s, ""]),
    ]),
  ].join("\n");
}

if (import.meta.main) process.stdout.write(reference());
