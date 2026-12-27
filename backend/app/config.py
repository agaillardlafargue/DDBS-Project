"""Settings, read from environment variables."""

import os

# directConnection: each server is a replica set whose member is registered under its
# Docker hostname, which the host cannot resolve.
SERVER_URIS = {
    "dbms1": os.environ.get("DBMS1_URI", "mongodb://localhost:27017/?directConnection=true"),
    "dbms2": os.environ.get("DBMS2_URI", "mongodb://localhost:27018/?directConnection=true"),
}
DB_NAME = os.environ.get("DB_NAME", "ddbs")

# How long to wait for a server before treating it as down.
SERVER_TIMEOUT_MS = int(os.environ.get("SERVER_TIMEOUT_MS", "2000"))

# Time between two checks of the servers, which also trigger repairs.
HEALTH_CHECK_SECONDS = float(os.environ.get("HEALTH_CHECK_SECONDS", "2"))

# One Redis cache per server.
CACHE_URIS = {
    "dbms1": os.environ.get("DBMS1_CACHE_URI", "redis://localhost:6379"),
    "dbms2": os.environ.get("DBMS2_CACHE_URI", "redis://localhost:6380"),
}
# Set to 0 to compare the speed with and without cache.
CACHE_ENABLED = os.environ.get("CACHE_ENABLED", "1") != "0"

# How long an answer can stay in the cache. Our writes remove it earlier. This limits
# how long changes made by other programs, such as the loader, stay unseen.
CACHE_SECONDS = int(os.environ.get("CACHE_SECONDS", "60"))

# HttpFS gateway to HDFS, which streams the article media (text, images, videos).
HDFS_URL = os.environ.get("HDFS_URL", "http://localhost:14000")
# HDFS folder holding the media, as /articles/<aid>/<file name>.
HDFS_MEDIA_DIR = os.environ.get("HDFS_MEDIA_DIR", "/articles")

# HDFS namenode web address, read by the monitoring.
HDFS_NAMENODE = os.environ.get("HDFS_NAMENODE", "localhost:9870")

# Built web interface (npm run build in frontend/). Served at / if it exists.
FRONTEND_DIR = os.environ.get(
    "FRONTEND_DIR", os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "dist")
)
