"""Fábrica de aplicaciones FastAPI con encabezados de seguridad y /health."""
import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
}


def create_app(title: str, modulo: str, version: str = "1.0.0", **kwargs) -> FastAPI:
    logging.basicConfig(level=logging.INFO, format=f"%(asctime)s [{modulo}] %(levelname)s %(name)s: %(message)s")
    app = FastAPI(title=title, version=version, **kwargs)
    log = logging.getLogger("http")

    @app.middleware("http")
    async def _security(request: Request, call_next):
        rid = request.headers.get("X-Request-Id") or uuid.uuid4().hex[:16]
        start = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:  # noqa: BLE001
            log.exception("Error no controlado en %s %s", request.method, request.url.path)
            response = JSONResponse({"detail": "Error interno"}, status_code=500)
        for k, v in SECURITY_HEADERS.items():
            response.headers.setdefault(k, v)
        response.headers["X-Request-Id"] = rid
        if request.url.path != "/health":
            log.info("%s %s -> %s (%.1f ms)", request.method, request.url.path, response.status_code,
                     (time.perf_counter() - start) * 1000)
        return response

    @app.get("/health", tags=["salud"])
    def health():
        return {"status": "ok", "modulo": modulo}

    return app
