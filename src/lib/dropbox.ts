// Dropbox API v2 client. Read-only: list a folder, resolve displayable/download
// URLs, refresh short-lived tokens. See docs/integrations.md → Dropbox.

const DROPBOX_API = "https://api.dropboxapi.com/2";
const DROPBOX_OAUTH_TOKEN = "https://api.dropboxapi.com/oauth2/token";
export const DROPBOX_AUTHORIZE_URL = "https://www.dropbox.com/oauth2/authorize";

/** Full-Dropbox read access so users can pick any existing folder. */
export const DROPBOX_SCOPES = [
  "account_info.read",
  "files.metadata.read",
  "files.content.read",
];

export interface DropboxTokens {
  accessToken: string;
  refreshToken: string | null;
  /** Seconds until the access token expires (Dropbox returns ~14400 = 4h). */
  expiresIn: number | null;
  accountId: string | null;
  scope: string | null;
}

export interface DropboxEntry {
  tag: "file" | "folder" | "deleted";
  name: string;
  id: string;
  path_lower: string;
  path_display: string;
  size?: number;
  client_modified?: string;
  server_modified?: string;
  content_hash?: string;
}

export class DropboxApiError extends Error {
  readonly status: number;
  constructor(status: number, statusText: string, path: string) {
    super(`Dropbox API error: ${status} ${statusText} (${path})`);
    this.name = "DropboxApiError";
    this.status = status;
  }
}

function requireEnv(name: "DROPBOX_CLIENT_ID" | "DROPBOX_CLIENT_SECRET"): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not configured`);
  return v;
}

/** Exchange an authorization code (offline access → refresh token). */
export async function exchangeDropboxCode(
  code: string,
  redirectUri: string
): Promise<DropboxTokens> {
  const body = new URLSearchParams({
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    client_id: requireEnv("DROPBOX_CLIENT_ID"),
    client_secret: requireEnv("DROPBOX_CLIENT_SECRET"),
  });
  return tokenRequest(body);
}

/** Trade a refresh token for a fresh short-lived access token. */
export async function refreshDropboxToken(refreshToken: string): Promise<DropboxTokens> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: requireEnv("DROPBOX_CLIENT_ID"),
    client_secret: requireEnv("DROPBOX_CLIENT_SECRET"),
  });
  const tokens = await tokenRequest(body);
  // Refresh responses omit the refresh token; keep the original.
  return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
}

async function tokenRequest(body: URLSearchParams): Promise<DropboxTokens> {
  const res = await fetch(DROPBOX_OAUTH_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new DropboxApiError(res.status, res.statusText, "oauth2/token");
  }
  const json = await res.json();
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresIn: typeof json.expires_in === "number" ? json.expires_in : null,
    accountId: json.account_id ?? null,
    scope: json.scope ?? null,
  };
}

export class DropboxClient {
  constructor(private accessToken: string) {}

  private async rpc<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${DROPBOX_API}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (res.status === 429) {
      const retry = parseInt(res.headers.get("Retry-After") || "2", 10);
      await new Promise((r) => setTimeout(r, Math.min(retry, 30) * 1000));
      return this.rpc<T>(path, body);
    }
    if (!res.ok) {
      throw new DropboxApiError(res.status, res.statusText, path);
    }
    return res.json() as Promise<T>;
  }

  async getCurrentAccount(): Promise<{ account_id: string; name: { display_name: string }; email: string }> {
    return this.rpc("/users/get_current_account", {});
  }

  /** All non-deleted entries directly under `folderPath` ("" = root). */
  async listFolder(folderPath: string): Promise<DropboxEntry[]> {
    const first = await this.rpc<{ entries: RawEntry[]; cursor: string; has_more: boolean }>(
      "/files/list_folder",
      { path: folderPath, recursive: false, include_media_info: true, limit: 2000 }
    );
    const entries = [...first.entries];
    let cursor = first.cursor;
    let hasMore = first.has_more;
    while (hasMore) {
      const next = await this.rpc<{ entries: RawEntry[]; cursor: string; has_more: boolean }>(
        "/files/list_folder/continue",
        { cursor }
      );
      entries.push(...next.entries);
      cursor = next.cursor;
      hasMore = next.has_more;
    }
    return entries.map(normalizeEntry).filter((e) => e.tag !== "deleted");
  }

  /** Cursor for change detection without downloading the listing. */
  async getLatestCursor(folderPath: string): Promise<string> {
    const res = await this.rpc<{ cursor: string }>("/files/list_folder/get_latest_cursor", {
      path: folderPath,
      recursive: false,
    });
    return res.cursor;
  }

  /**
   * Temporary direct link to a file's bytes. NOTE: expires in ~4h and is bound to
   * this access token — use it to mirror bytes at build time, never to bake into
   * static output. See docs/integrations.md.
   */
  async getTemporaryLink(filePath: string): Promise<string> {
    const res = await this.rpc<{ link: string }>("/files/get_temporary_link", { path: filePath });
    return res.link;
  }
}

interface RawEntry {
  ".tag": "file" | "folder" | "deleted";
  name: string;
  id?: string;
  path_lower?: string;
  path_display?: string;
  size?: number;
  client_modified?: string;
  server_modified?: string;
  content_hash?: string;
}

function normalizeEntry(e: RawEntry): DropboxEntry {
  return {
    tag: e[".tag"],
    name: e.name,
    id: e.id ?? "",
    path_lower: e.path_lower ?? "",
    path_display: e.path_display ?? "",
    size: e.size,
    client_modified: e.client_modified,
    server_modified: e.server_modified,
    content_hash: e.content_hash,
  };
}
