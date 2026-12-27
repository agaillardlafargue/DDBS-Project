"""Bulk load user.dat, article.dat and read.dat into the two MongoDB servers.

Each row is converted to the types of schema/init.js and written to the
servers given by the fragmentation catalog. Rows keep the generator's id as _id, so
running the loader again skips rows already loaded instead of duplicating them.

After a successful load, the aggregation jobs run (ddbs/jobs.py): Be-Read, then Popular-Rank.

Usage (inside the Docker network):
    python -m ddbs.load /dataset              # load, then compute Be-Read and Popular-Rank
    python -m ddbs.load /dataset --reset      # empty all collections first
    python -m ddbs.load /dataset --no-jobs    # load only
"""

import argparse
import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

from pymongo import MongoClient
from pymongo.errors import BulkWriteError

from ddbs import catalog, jobs
from ddbs.media import stored_name

DUPLICATE_KEY = 11000
COLLECTIONS = ["user", "article", "read", "be_read", "popular_rank"]


# ------------------------------------------------------------------ conversions

def _names(value):
    """'a.jpg,b.jpg,' -> ['a.jpg', 'b.jpg'];  '' -> []"""
    return [name for name in value.split(",") if name]


def convert_user(row):
    doc = {"_id": row.pop("id"), **row}
    doc["timestamp"] = int(doc["timestamp"])
    doc["obtainedCredits"] = int(doc["obtainedCredits"])
    return doc


def convert_article(row):
    doc = {"_id": row.pop("id"), **row}
    doc["timestamp"] = int(doc["timestamp"])
    doc["image"] = _names(doc["image"])
    doc["video"] = [stored_name(name) for name in _names(doc["video"])]
    return doc


def convert_read(row):
    doc = {"_id": row.pop("id"), **row}
    doc["timestamp"] = int(doc["timestamp"])
    doc["readTimeLength"] = int(doc["readTimeLength"])
    for flag in ("agreeOrNot", "commentOrNot", "shareOrNot"):
        doc[flag] = doc[flag] == "1"
    return doc


def rows(path):
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


# ------------------------------------------------------------------ batched writer

class Writer:
    """Buffers documents per (server, collection) and inserts them in batches."""

    def __init__(self, dbs, batch_size):
        self.dbs = dbs
        self.batch_size = batch_size
        self.buffers = defaultdict(list)
        self.inserted = Counter()
        self.skipped = Counter()

    def add(self, site, collection, doc):
        buffer = self.buffers[(site, collection)]
        buffer.append(doc)
        if len(buffer) >= self.batch_size:
            self.flush(site, collection)

    def flush(self, site, collection):
        docs = self.buffers.pop((site, collection), [])
        if not docs:
            return
        try:
            result = self.dbs[site][collection].insert_many(docs, ordered=False)
            self.inserted[(site, collection)] += len(result.inserted_ids)
        except BulkWriteError as e:
            errors = e.details["writeErrors"]
            others = [err for err in errors if err["code"] != DUPLICATE_KEY]
            if others:
                err = others[0]
                detail = json.dumps(err.get("errInfo", {}), default=str)[:800]
                sys.exit(f"{site}.{collection}: {err['errmsg']}\n{detail}")
            self.inserted[(site, collection)] += e.details["nInserted"]
            self.skipped[(site, collection)] += len(errors)

    def flush_all(self):
        for site, collection in list(self.buffers):
            self.flush(site, collection)


# ------------------------------------------------------------------ steps

def load_users(path, writer):
    uid_site = {}
    for row in rows(path):
        doc = convert_user(row)
        (site,) = catalog.user_sites(doc["region"])
        uid_site[doc["uid"]] = site
        writer.add(site, "user", doc)
    writer.flush_all()
    return uid_site


def load_articles(path, writer):
    for row in rows(path):
        doc = convert_article(row)
        for site in catalog.article_sites(doc["category"]):
            writer.add(site, "article", doc)
    writer.flush_all()


def load_reads(path, writer, uid_site):
    for row in rows(path):
        doc = convert_read(row)
        if doc["uid"] not in uid_site:
            sys.exit(f"read {doc['_id']} refers to unknown user {doc['uid']}")
        for site in catalog.read_sites(uid_site[doc["uid"]]):
            writer.add(site, "read", doc)
    writer.flush_all()


def check_placement(dbs, expected):
    """Compares what is stored with what the files contain. Returns a list of problems."""
    problems = []
    count = {(s, c): dbs[s][c].count_documents({}) for s in dbs for c in ("user", "article", "read")}

    if count["dbms1", "user"] + count["dbms2", "user"] != expected["user"]:
        problems.append("user: the two fragments do not add up to the file")
    if count["dbms2", "article"] != expected["article"]:
        problems.append("article: DBMS2 should hold every article")
    if count["dbms1", "article"] != expected["science"]:
        problems.append("article: DBMS1 should hold exactly the science articles")
    if count["dbms1", "read"] + count["dbms2", "read"] != expected["read"]:
        problems.append("read: the two fragments do not add up to the file")

    for site in dbs:
        db = dbs[site]
        wrong_region = db.user.count_documents({"region": {"$nin": [r for r, s in catalog.REGION_SITE.items() if s == site]}})
        wrong_category = db.article.count_documents({"category": {"$nin": [c for c, s in catalog.CATEGORY_SITES.items() if site in s]}})
        foreign_reads = set(db.read.distinct("uid")) - set(db.user.distinct("uid"))
        if wrong_region:
            problems.append(f"{site}: {wrong_region} users from another region")
        if wrong_category:
            problems.append(f"{site}: {wrong_category} articles of another category")
        if foreign_reads:
            problems.append(f"{site}: reads by {len(foreign_reads)} users stored on the other server")
    return count, problems


# ------------------------------------------------------------------ main

def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("dataset", type=Path, help="folder with user.dat, article.dat and read.dat")
    parser.add_argument("--batch-size", type=int, default=10_000)
    parser.add_argument("--no-jobs", action="store_true",
                        help="do not compute Be-Read and Popular-Rank after loading")
    parser.add_argument("--reset", action="store_true",
                        help="delete all documents of every collection on both servers first")
    args = parser.parse_args()

    files = {name: args.dataset / f"{name}.dat" for name in ("user", "article", "read")}
    missing = [str(p) for p in files.values() if not p.is_file()]
    if missing:
        sys.exit(f"missing files: {', '.join(missing)}")

    clients = {site: MongoClient(uri, serverSelectionTimeoutMS=5000) for site, uri in catalog.SITES.items()}
    dbs = {site: client[catalog.DB_NAME] for site, client in clients.items()}
    for site, client in clients.items():
        client.admin.command("ping")
        absent = set(COLLECTIONS) - set(dbs[site].list_collection_names())
        if absent:
            sys.exit(f"{site} has no collections {sorted(absent)}: run scripts/init-schema.sh first")

    if args.reset:
        for site in dbs:
            for collection in COLLECTIONS:
                dbs[site][collection].delete_many({})
        print("Emptied all collections on both servers.")

    writer = Writer(dbs, args.batch_size)
    timings = {}

    start = time.perf_counter()
    uid_site = load_users(files["user"], writer)
    timings["user"] = time.perf_counter() - start

    start = time.perf_counter()
    load_articles(files["article"], writer)
    timings["article"] = time.perf_counter() - start

    start = time.perf_counter()
    load_reads(files["read"], writer, uid_site)
    timings["read"] = time.perf_counter() - start

    expected = {
        "user": len(uid_site),
        "article": sum(1 for _ in rows(files["article"])),
        "science": sum(1 for r in rows(files["article"]) if r["category"] == "science"),
        "read": sum(1 for _ in rows(files["read"])),
    }
    count, problems = check_placement(dbs, expected)

    print(f"\n{'collection':<10} {'seconds':>8} {'inserted':>10} {'skipped':>8} {'DBMS1':>9} {'DBMS2':>9}")
    for collection in ("user", "article", "read"):
        inserted = writer.inserted["dbms1", collection] + writer.inserted["dbms2", collection]
        skipped = writer.skipped["dbms1", collection] + writer.skipped["dbms2", collection]
        print(f"{collection:<10} {timings[collection]:>8.1f} {inserted:>10,} {skipped:>8,} "
              f"{count['dbms1', collection]:>9,} {count['dbms2', collection]:>9,}")
    print("\n'skipped' rows were already loaded. DBMS1 and DBMS2 columns are the stored totals.")

    if problems:
        print("\nPlacement check FAILED:")
        for problem in problems:
            print(f"  - {problem}")
        sys.exit(1)
    print("Placement check passed: every row is on the right server(s).")

    if args.no_jobs:
        print("\nSkipped Be-Read and Popular-Rank (--no-jobs). Run them with: python -m ddbs.jobs")
        return
    print()
    jobs.run_be_read(dbs)
    jobs.run_popular_rank(dbs)


if __name__ == "__main__":
    main()
