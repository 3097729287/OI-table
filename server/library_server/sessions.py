from secrets import token_urlsafe
from threading import Lock
from time import monotonic

SESSION_LIFETIME = 8 * 60 * 60


class AdminSessions:
    def __init__(self):
        self._sessions: dict[str, float] = {}
        self._lock = Lock()

    def create(self, previous: str | None) -> str:
        session = token_urlsafe(32)
        with self._lock:
            now = monotonic()
            self._sessions = {
                key: deadline for key, deadline in self._sessions.items()
                if deadline > now and key != previous
            }
            if len(self._sessions) >= 128:
                del self._sessions[next(iter(self._sessions))]
            self._sessions[session] = now + SESSION_LIFETIME
        return session

    def valid(self, session: str | None) -> bool:
        if session is None:
            return False
        with self._lock:
            return self._sessions.get(session, 0) > monotonic()

    def revoke(self, session: str | None):
        if session is not None:
            with self._lock:
                self._sessions.pop(session, None)
