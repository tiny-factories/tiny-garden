// Google Drive API v3 client. Read-only over the drive.file scope: list a folder's
// children and download bytes. drive.file (non-sensitive, granted per-folder via the
// Google Picker) avoids the annual CASA audit that drive.readonly triggers.
// See docs/integrations.md → Google Drive.

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const GOOGLE_OAUTH_TOKEN = "https://oauth2.googleapis.com/token";
export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";

/** Non-sensitive per-file scope. Do NOT switch to drive.readonly (restricted → CASA). */
export const DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "openid",
  "email",
];

export const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

export interface DriveTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
  scope: string | null;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
  modifiedTime?: string;
  md5Checksum?: string;
  imageMediaMetadata?: { width?: number; height?: number };
  videoMediaMetadata?: { width?: number; height?: number; durationMillis?: string };
}

export class DriveApiError extends Error {
  readonly status: number;
  constructor(status: number, statusText: string, path: string) {
    super(`Google Drive API error: ${status} ${statusText} (${path})`);
    this.name = "DriveApiError";
    this.status = status;
  }
}

function requireEnv(name: "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET"): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not configured`);
  return v;
}

export async function exchangeGoogleCode(
  code: string,
  redirectUri: string
): Promise<DriveTokens> {
  const body = new URLSearchParams({
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    client_id: requireEnv("GOOGLE_CLIENT_ID"),
    client_secret: requireEnv("GOOGLE_CLIENT_SECRET"),
  });
  return tokenRequest(body);
}

export async function refreshGoogleToken(refreshToken: string): Promise<DriveTokens> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: requireEnv("GOOGLE_CLIENT_ID"),
    client_secret: requireEnv("GOOGLE_CLIENT_SECRET"),
  });
  const tokens = await tokenRequest(body);
  return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
}

async function tokenRequest(body: URLSearchParams): Promise<DriveTokens> {
  const res = await fetch(GOOGLE_OAUTH_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new DriveApiError(res.status, res.statusText, "oauth2/token");
  }
  const json = await res.json();
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresIn: typeof json.expires_in === "number" ? json.expires_in : null,
    scope: json.scope ?? null,
  };
}

const FILE_FIELDS =
  "id,name,mimeType,size,modifiedTime,md5Checksum,imageMediaMetadata,videoMediaMetadata";

export class DriveClient {
  constructor(private accessToken: string) {}

  private async get<T>(path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(`${DRIVE_API}${path}`);
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (res.status === 429 || res.status === 403) {
      // Simple single backoff; production should exponential-backoff (see docs).
      await new Promise((r) => setTimeout(r, 2000));
      const retry = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      });
      if (!retry.ok) throw new DriveApiError(retry.status, retry.statusText, path);
      return retry.json() as Promise<T>;
    }
    if (!res.ok) throw new DriveApiError(res.status, res.statusText, path);
    return res.json() as Promise<T>;
  }

  /** Direct children of a folder (non-trashed), paginated. */
  async listFolderChildren(folderId: string): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const params: Record<string, string> = {
        q: `'${folderId}' in parents and trashed=false`,
        fields: `nextPageToken, files(${FILE_FIELDS})`,
        pageSize: "1000",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      };
      if (pageToken) params.pageToken = pageToken;
      const page = await this.get<{ files: DriveFile[]; nextPageToken?: string }>("/files", params);
      files.push(...(page.files || []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  }

  async getFileMetadata(fileId: string): Promise<DriveFile> {
    return this.get<DriveFile>(`/files/${fileId}`, {
      fields: FILE_FIELDS,
      supportsAllDrives: "true",
    });
  }

  /** An authenticated URL that returns the file bytes (alt=media). */
  downloadUrl(fileId: string): string {
    return `${DRIVE_API}/files/${fileId}?alt=media&supportsAllDrives=true`;
  }

  get authHeader(): Record<string, string> {
    return { Authorization: `Bearer ${this.accessToken}` };
  }
}
