// Session history in localStorage. Audio is never stored, only results.
const KEY = "talktime.sessions.v1";

export function listSessions(storage = localStorage) {
  try {
    return JSON.parse(storage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export function saveSession(session, storage = localStorage) {
  const sessions = listSessions(storage);
  const entry = {
    id: session.id || `s${Date.now()}`,
    savedAt: new Date().toISOString(),
    ...session,
  };
  const i = sessions.findIndex((s) => s.id === entry.id);
  if (i >= 0) sessions[i] = entry;
  else sessions.unshift(entry);
  storage.setItem(KEY, JSON.stringify(sessions));
  return entry;
}

export function loadSession(id, storage = localStorage) {
  return listSessions(storage).find((s) => s.id === id) || null;
}

export function deleteSession(id, storage = localStorage) {
  const sessions = listSessions(storage).filter((s) => s.id !== id);
  storage.setItem(KEY, JSON.stringify(sessions));
}
