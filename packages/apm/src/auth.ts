// Credentials per git host: environment, then the OS keychain (Bun.secrets), then the gh CLI. Tokens never land in
// argv or URLs; git gets them through GIT_CONFIG_* (http.extraHeader).
import { $ } from "bun";

export const SERVICE = "agentkit-apm";

export type Credential = { token: string; source: string };

const isGithub = (host: string) =>
  host === "github.com" ||
  host.endsWith(".ghe.com") ||
  host === Bun.env.GITHUB_HOST;
const isGitlab = (host: string) => host.includes("gitlab");
const isAdo = (host: string) =>
  host === "dev.azure.com" || host.endsWith(".visualstudio.com");

/** The variables apm reads for `host`, most specific first. */
export function envVars(host: string): string[] {
  const own = `AGENTKIT_APM_TOKEN_${host.toUpperCase().replaceAll(/[^A-Z0-9]/g, "_")}`;
  if (isGithub(host))
    return [own, "GITHUB_APM_PAT", "GITHUB_TOKEN", "GH_TOKEN"];
  if (isGitlab(host)) return [own, "GITLAB_APM_PAT", "GITLAB_TOKEN"];
  if (isAdo(host)) return [own, "ADO_APM_PAT", "AZURE_DEVOPS_EXT_PAT"];
  return [own];
}

async function keychain(host: string): Promise<string | undefined> {
  try {
    return (
      (await Bun.secrets.get({ service: SERVICE, name: host })) ?? undefined
    );
  } catch {
    return undefined; // no keychain (headless Linux without a secret service)
  }
}

export async function credential(
  host: string,
): Promise<Credential | undefined> {
  if (!host) return undefined;
  for (const v of envVars(host))
    if (Bun.env[v]?.trim())
      return { token: Bun.env[v]!.trim(), source: `env ${v}` };
  const k = await keychain(host);
  if (k) return { token: k, source: `keychain ${SERVICE}/${host}` };
  if (isGithub(host) && Bun.which("gh")) {
    const r = await $`gh auth token --hostname ${host}`.quiet().nothrow();
    const t = r.stdout.toString().trim();
    if (!r.exitCode && t) return { token: t, source: "gh auth token" };
  }
  return undefined;
}

export async function store(host: string, token: string) {
  await Bun.secrets.set({ service: SERVICE, name: host, value: token });
}
export async function forget(host: string): Promise<boolean> {
  try {
    return await Bun.secrets.delete({ service: SERVICE, name: host });
  } catch {
    return false;
  }
}

/** Environment that makes git send the token to `host` over HTTPS (no prompt either way). */
export function gitEnv(
  host: string,
  cred?: Credential,
): Record<string, string> {
  const env: Record<string, string> = { GIT_TERMINAL_PROMPT: "0" };
  if (!cred) return env;
  const user = isAdo(host)
    ? "pat"
    : isGitlab(host)
      ? "oauth2"
      : "x-access-token";
  const basic = Buffer.from(`${user}:${cred.token}`).toString("base64");
  return {
    ...env,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `http.https://${host}/.extraHeader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

/** Authorization header for host REST APIs (GitHub, GitLab, ADO). */
export function authHeader(
  host: string,
  cred?: Credential,
): Record<string, string> {
  if (!cred) return {};
  if (isAdo(host))
    return {
      Authorization: `Basic ${Buffer.from(`:${cred.token}`).toString("base64")}`,
    };
  return { Authorization: `Bearer ${cred.token}` };
}
