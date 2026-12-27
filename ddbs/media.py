"""Upload article media (text, images, videos) to HDFS through WebHDFS.

Reads the generator's folders articles/article<aid>/ and writes each file to
/articles/<aid>/<file name>. Files already in HDFS with the
same size are skipped, so an interrupted upload can be resumed by running it again.

The generator's videos are .flv files, which browsers cannot play. They are stored as .mp4:
the H.264 and AAC streams are copied, not re-encoded, so this is fast and lossless. The
loader uses the same names (`stored_name`).

Usage (inside the Docker network):
    python -m ddbs.media /dataset/articles
"""

import argparse
import http.client
import json
import os
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit

NAMENODE = os.environ.get("HDFS_NAMENODE", "namenode:9870")
REPLICATION = os.environ.get("HDFS_REPLICATION", "2")
HDFS_ROOT = "/articles"
USER = "root"


def _request(host, method, url, body=None, headers=None):
    conn = http.client.HTTPConnection(host, timeout=600)
    try:
        conn.request(method, url, body=body, headers=headers or {})
        response = conn.getresponse()
        return response.status, response.getheader("Location"), response.read()
    finally:
        conn.close()


def _url(path, **params):
    return f"/webhdfs/v1{quote(path)}?{urlencode({'user.name': USER, **params})}"


def list_sizes(path):
    """{file name: size} of an HDFS folder, empty if it does not exist."""
    status, _, body = _request(NAMENODE, "GET", _url(path, op="LISTSTATUS"))
    if status == 404:
        return {}
    if status != 200:
        raise RuntimeError(f"LISTSTATUS {path}: HTTP {status} {body[:200]!r}")
    return {f["pathSuffix"]: f["length"] for f in json.loads(body)["FileStatuses"]["FileStatus"]}


def upload(local, hdfs_path):
    # Step 1: the namenode answers with a redirect to the datanode that will receive the data.
    status, location, body = _request(
        NAMENODE, "PUT", _url(hdfs_path, op="CREATE", overwrite="true", replication=REPLICATION))
    if status != 307:
        raise RuntimeError(f"CREATE {hdfs_path}: HTTP {status} {body[:200]!r}")
    target = urlsplit(location)
    # Step 2: send the file to that datanode.
    with open(local, "rb") as f:
        size = os.fstat(f.fileno()).st_size
        status, _, body = _request(target.netloc, "PUT", f"{target.path}?{target.query}", body=f,
                                   headers={"Content-Length": str(size),
                                            "Content-Type": "application/octet-stream"})
    if status != 201:
        raise RuntimeError(f"upload {hdfs_path}: HTTP {status} {body[:200]!r}")
    return size


def delete(hdfs_path):
    status, _, body = _request(NAMENODE, "DELETE", _url(hdfs_path, op="DELETE"))
    if status != 200:
        raise RuntimeError(f"DELETE {hdfs_path}: HTTP {status} {body[:200]!r}")


def stored_name(name):
    """Name of a media file once stored: videos are converted to .mp4."""
    return name.removesuffix(".flv") + ".mp4" if name.endswith(".flv") else name


def convert(video, target):
    """Rewrite a video as .mp4 without re-encoding it. The same input gives the same file."""
    import imageio_ffmpeg  # only here, so that the loader does not need it

    subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y", "-i", str(video), "-c", "copy",
         "-fflags", "+bitexact", "-movflags", "+faststart", str(target)],
        check=True)


def upload_article(folder):
    """Uploads one article folder. Returns (files uploaded, files skipped, bytes uploaded)."""
    aid = folder.name.removeprefix("article")
    target = f"{HDFS_ROOT}/{aid}"
    present = list_sizes(target)
    uploaded = skipped = size = 0
    with tempfile.TemporaryDirectory() as converted:
        for file in sorted(folder.iterdir()):
            name, original = stored_name(file.name), file.name
            if name != original:
                convert(file, Path(converted, name))
                file = Path(converted, name)
            if present.get(name) == file.stat().st_size:
                skipped += 1
            else:
                size += upload(file, f"{target}/{name}")
                uploaded += 1
            if name != original and original in present:
                delete(f"{target}/{original}")  # uploaded before videos were converted
    return uploaded, skipped, size


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("articles", type=Path, help="the generator's articles/ folder")
    parser.add_argument("--workers", type=int, default=8, help="articles uploaded in parallel")
    args = parser.parse_args()

    folders = sorted((p for p in args.articles.iterdir() if p.is_dir() and p.name.startswith("article")),
                     key=lambda p: int(p.name.removeprefix("article")))
    if not folders:
        sys.exit(f"no article<aid> folders in {args.articles}")
    print(f"Uploading {len(folders):,} article folders to hdfs://{NAMENODE.split(':')[0]}{HDFS_ROOT} "
          f"with {REPLICATION} cop{'y' if REPLICATION == '1' else 'ies'} per file")

    start = time.perf_counter()
    uploaded = skipped = total = 0
    with ThreadPoolExecutor(args.workers) as pool:
        for i, (up, skip, size) in enumerate(pool.map(upload_article, folders), 1):
            uploaded, skipped, total = uploaded + up, skipped + skip, total + size
            if i % 500 == 0 or i == len(folders):
                elapsed = time.perf_counter() - start
                print(f"  {i:>6,}/{len(folders):,} articles  {total / 1e9:6.2f} GB  "
                      f"{total / 1e6 / max(elapsed, 1e-9):6.1f} MB/s")

    elapsed = time.perf_counter() - start
    print(f"Done in {elapsed:.1f} s: {uploaded:,} files uploaded ({total / 1e9:.2f} GB), "
          f"{skipped:,} already present.")


if __name__ == "__main__":
    main()
