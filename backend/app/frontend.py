"""Serves the built web interface (frontend/dist) from the API, for the demo.

Paths that are not files, such as /articles/12, get index.html: the React app reads
the path itself. Paths under /api never do, so a wrong API path still gets a 404.
"""

import os

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException


class SinglePageApp(StaticFiles):
    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as error:
            if error.status_code != 404 or path == "api" or path.startswith("api/"):
                raise
            return await super().get_response("index.html", scope)


def serve_frontend(app: FastAPI, directory: str) -> bool:
    """Serve the interface at / if it has been built. Call after adding the API routes."""
    if not os.path.isfile(os.path.join(directory, "index.html")):
        return False
    app.mount("/", SinglePageApp(directory=directory, html=True), name="frontend")
    return True
