"""Drop this file into a Python backend. Tell it which requests worked and which failed; it keeps a bounded sample
and produces the report that connect/triage.js reads. Standard library only, no network calls.

    incidents = Collector()
    incidents.ok(user.id, {"plan": user.plan, "app_version": 4.8})
    incidents.fail(user.id, {"plan": user.plan, "app_version": 3.9}, str(error))
    incidents.write("incident.json")

Pass the SAME identifier and trait names your app gives Flagsmith. Do not pass secrets or personal data as traits.
"""
import json
import re
import threading
import time
from collections import OrderedDict

_SCRUB = [
    (re.compile(r"\b(bearer|token|api[_-]?key|password|secret)([\"'\s:=]+)[^\s\"',;]+", re.I), r"\1\2[removed]"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "[email]"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+"), "[jwt]"),
    (re.compile(r"\b\d{12,19}\b"), "[number]"),
]


def scrub(text):
    """Removes the usual personal data and credentials from error texts. Extend it for your own formats."""
    for pattern, replacement in _SCRUB:
        text = pattern.sub(replacement, text)
    return text


class Collector:
    def __init__(self, max_failing=100, max_healthy=200, window_seconds=1800):
        self._failing, self._healthy = OrderedDict(), OrderedDict()
        self._limits = (max_failing, max_healthy)
        self._window = window_seconds
        self._lock = threading.Lock()

    @staticmethod
    def _keep(store, limit, key, row):
        store.pop(key, None)
        store[key] = row
        if len(store) > limit:
            store.popitem(last=False)

    def ok(self, user_id, traits=None):
        with self._lock:
            if str(user_id) not in self._failing:
                self._keep(self._healthy, self._limits[1], str(user_id), {"traits": dict(traits or {}), "at": time.time()})

    def fail(self, user_id, traits=None, error=""):
        with self._lock:
            self._healthy.pop(str(user_id), None)
            row = {"traits": dict(traits or {}), "error": scrub(str(error))[:300], "at": time.time()}
            self._keep(self._failing, self._limits[0], str(user_id), row)

    def report(self):
        since = time.time() - self._window
        with self._lock:
            def rows(store):
                return [{"id": k, **{n: v for n, v in r.items() if n != "at"}} for k, r in store.items() if r["at"] >= since]

            result = {"affected": rows(self._failing), "healthy": rows(self._healthy)}
        # JSON cannot say that a whole number such as 4.0 is a decimal, and Flagsmith compares decimals differently
        floats = {n for r in result["affected"] + result["healthy"] for n, v in r["traits"].items() if isinstance(v, float)}
        if floats:
            result["floatTraits"] = sorted(floats)
        return result

    def write(self, path):
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(self.report(), handle, indent=2)
