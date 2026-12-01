"""Dev-only disk cache for Nominatim/OSRM responses, keyed by call args.

Not a correctness requirement (see .plans/fuel-router-spec.md). Avoids re-hitting
the live geocoder/router on every manual re-test of the same (start, finish)
while iterating locally. Safe to disable via DEV_REQUEST_CACHE_ENABLED.
"""
import json
import threading
import atexit
from functools import wraps

from django.conf import settings

_lock = threading.Lock()
_cache = None
_dirty = False


def _load():
    path = settings.DEV_REQUEST_CACHE_PATH
    if not path.exists():
        return {}
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (json.JSONDecodeError, OSError):
        return {}


def _save(cache):
    path = settings.DEV_REQUEST_CACHE_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(cache, f)


def _flush():
    global _dirty
    with _lock:
        if _dirty and _cache is not None:
            _save(_cache)
            _dirty = False


atexit.register(_flush)


def cached(key_fn, required_keys=()):
    """Decorate a function whose return value is JSON-serializable."""
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            global _cache, _dirty
            if not settings.DEV_REQUEST_CACHE_ENABLED:
                return fn(*args, **kwargs)
            key = f"{fn.__module__}.{fn.__name__}:{key_fn(*args, **kwargs)}"
            with _lock:
                if _cache is None:
                    _cache = _load()
                if key in _cache and all(k in _cache[key] for k in required_keys):
                    return _cache[key]
            result = fn(*args, **kwargs)
            with _lock:
                _cache[key] = result
                _dirty = True
            return result
        return wrapper
    return decorator
