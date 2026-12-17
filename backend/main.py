import json
import logging
import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app import api, auth, store

app = FastAPI(title="Dynamic Menu", version="1.0")
origin = os.environ["ORIGIN"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get(
        "origin"
    ) not in (None, origin):
        return JSONResponse({"detail": "Invalid origin"}, 403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    logging.getLogger("uvicorn.error").info(
        json.dumps(
            dict(
                path=request.url.path,
                method=request.method,
                status=response.status_code,
            )
        )
    )
    return response


@app.exception_handler(RequestValidationError)
@app.exception_handler(ValidationError)
async def invalid(request, exc):
    return JSONResponse(
        {
            "detail": "Invalid fields: "
            + ", ".join(
                str(e["loc"][-1] if e["loc"] else e["msg"]) for e in exc.errors()[:5]
            )
        },
        422,
    )


@app.exception_handler(Exception)
async def error(request, exc):
    logging.exception("Request failed")
    return JSONResponse({"detail": "Service error"}, 500)


@app.get("/health")
def health() -> dict[str, str]:
    store.get("GROUP", "health")
    return {"status": "ok"}


for router in [auth.router, api.router]:
    app.include_router(router, prefix="/api/v1")
