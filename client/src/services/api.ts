import { SERVER_URL, SERVER_URL_ERROR } from './config';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  if (SERVER_URL_ERROR) throw new ApiError(0, SERVER_URL_ERROR);
  let res: Response;
  try {
    res = await fetch(`${SERVER_URL}/api${path}`, {
      method,
      headers: body !== undefined && !(body instanceof Blob) ? { 'Content-Type': 'application/json', ...headers } : headers,
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Error ${res.status}`);
  return data as T;
}

export interface CreatedRoom {
  roomId: string;
  inviteCode: string;
  adminKey: string;
  sessionToken: string;
  participantId: string;
}

export interface InvitePreview {
  roomId: string;
  name: string;
  status: 'OPEN' | 'LOCKED' | 'CLOSED';
  dmName: string;
  participants: { displayName: string; role: 'DM' | 'PLAYER'; connected: boolean }[];
}

export interface RoomSummary {
  roomId: string;
  valid: boolean;
  reason?: string;
  role?: 'DM' | 'PLAYER';
  displayName?: string;
  name?: string;
  status?: string;
  updatedAt?: string;
  inviteCode?: string;
}

const auth = (roomId: string, token: string) => ({ Authorization: `Bearer ${token}`, 'X-Room-Id': roomId });

export const api = {
  createRoom: (roomName: string, displayName: string) => request<CreatedRoom>('POST', '/rooms', { roomName, displayName }),
  invite: (code: string) => request<InvitePreview>('GET', `/invite/${encodeURIComponent(code)}`),
  join: (code: string, displayName: string) =>
    request<{ roomId: string; participantId: string; sessionToken: string }>('POST', `/invite/${encodeURIComponent(code)}/join`, { displayName }),
  recover: (adminKey: string) => request<{ roomId: string; inviteCode: string; sessionToken: string }>('POST', '/recover', { adminKey }),
  summary: (sessions: { roomId: string; sessionToken: string }[]) => request<{ rooms: RoomSummary[] }>('POST', '/rooms/summary', { sessions }),
  duplicate: (roomId: string, token: string) => request<CreatedRoom>('POST', `/rooms/${roomId}/duplicate`, undefined, auth(roomId, token)),
  uploadAvatar: (roomId: string, token: string, characterId: string, file: File) =>
    request<{ avatarUrl: string }>('PUT', `/characters/${characterId}/avatar`, file, { ...auth(roomId, token), 'Content-Type': file.type }),
  deleteAvatar: (roomId: string, token: string, characterId: string) => request('DELETE', `/characters/${characterId}/avatar`, undefined, auth(roomId, token)),
};
