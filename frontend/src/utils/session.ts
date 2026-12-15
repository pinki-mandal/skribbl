import type { AvatarConfig } from '../types/domain';
import { DEFAULT_AVATAR } from '../types/domain';

export interface StoredRoomSession {
  roomCode: string;
  playerId: string;
  reconnectToken: string;
  playerName: string;
}

export interface InviteParams {
  roomCode: string;
  inviteToken?: string;
  spectate?: boolean;
}

const SESSION_KEY = 'skribbl_active_room_session';
const PROFILE_KEY = 'skribbl_player_profile';

export function saveRoomSession(session: StoredRoomSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function loadRoomSession(): StoredRoomSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredRoomSession>;
    if (parsed.roomCode && parsed.playerId && parsed.reconnectToken && parsed.playerName) {
      return parsed as StoredRoomSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearRoomSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function savePlayerProfile(playerName: string, avatar: AvatarConfig): void {
  try {
    sessionStorage.setItem(PROFILE_KEY, JSON.stringify({ playerName, avatar }));
  } catch {
    // Ignore storage errors
  }
}

export function loadPlayerProfile(): { playerName: string; avatar: AvatarConfig } {
  try {
    const raw = sessionStorage.getItem(PROFILE_KEY);
    if (!raw) return { playerName: '', avatar: DEFAULT_AVATAR };
    const parsed = JSON.parse(raw) as { playerName?: string; avatar?: AvatarConfig };
    return {
      playerName: typeof parsed.playerName === 'string' ? parsed.playerName : '',
      avatar: parsed.avatar ?? DEFAULT_AVATAR,
    };
  } catch {
    return { playerName: '', avatar: DEFAULT_AVATAR };
  }
}

export function parseInviteFromUrl(): InviteParams | null {
  const params = new URLSearchParams(window.location.search);
  const rawRoom = params.get('room');
  if (!rawRoom) return null;

  const roomCode = rawRoom.trim().toUpperCase();
  const inviteToken = params.get('invite')?.trim() || undefined;
  const spectate = params.get('spectate') === '1' || params.get('spectate') === 'true';
  return { roomCode, inviteToken, spectate };
}

export function clearInviteFromUrl(): void {
  const url = new URL(window.location.href);
  if (
    url.searchParams.has('room') ||
    url.searchParams.has('invite') ||
    url.searchParams.has('spectate')
  ) {
    url.searchParams.delete('room');
    url.searchParams.delete('invite');
    url.searchParams.delete('spectate');
    window.history.replaceState({}, '', url.pathname + url.search);
  }
}

export function validatePlayerNameClient(raw: string): string | null {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2) {
    return 'Please enter a player name (at least 2 characters).';
  }
  if (cleaned.length > 20) {
    return 'Player name must be 20 characters or fewer.';
  }
  return null;
}
