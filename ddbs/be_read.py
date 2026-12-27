"""Populate Be-Read from Read.

Reads are fragmented by user, so the reads of one article are spread over both servers.
Each server groups its own reads by article, the job merges the partial results, then
writes each row to the servers holding the article: science on both, technology on DBMS2.

The rows have the same format as the API's live updates and repairs
(backend/app/sync.py, `_recount`): `...Num` counts read records, `...UidList` holds
each user once, sorted, and `timestamp` is the time of the most recent read.

Every row is recomputed from scratch, so running the job again is harmless.
"""

from collections import defaultdict

from pymongo import ReplaceOne

from ddbs import catalog

ACTIONS = ("read", "comment", "agree", "share")
BATCH = 1000


def _count_if(flag):
    return {"$sum": {"$cond": [f"${flag}", 1, 0]}}


def _users_if(flag):
    return {"$addToSet": {"$cond": [f"${flag}", "$uid", "$$REMOVE"]}}


# Runs on each server, over its own fragment of Read.
PARTIAL_COUNTS = [
    {"$group": {
        "_id": "$aid",
        "timestamp": {"$max": "$timestamp"},
        "readNum": {"$sum": 1},
        "readUidList": {"$addToSet": "$uid"},
        "commentNum": _count_if("commentOrNot"),
        "commentUidList": _users_if("commentOrNot"),
        "agreeNum": _count_if("agreeOrNot"),
        "agreeUidList": _users_if("agreeOrNot"),
        "shareNum": _count_if("shareOrNot"),
        "shareUidList": _users_if("shareOrNot"),
    }},
]


def compute(dbs):
    """Be-Read rows of every article that has at least one read, keyed by aid."""
    merged = {}
    for db in dbs.values():
        for part in db.read.aggregate(PARTIAL_COUNTS, allowDiskUse=True):
            aid = part["_id"]
            row = merged.setdefault(aid, {
                "timestamp": part["timestamp"],
                **{f"{a}Num": 0 for a in ACTIONS},
                **{f"{a}UidList": set() for a in ACTIONS},
            })
            row["timestamp"] = max(row["timestamp"], part["timestamp"])
            for action in ACTIONS:
                row[f"{action}Num"] += part[f"{action}Num"]
                row[f"{action}UidList"].update(part[f"{action}UidList"])

    rows = {}
    for aid, row in merged.items():
        rows[aid] = {"_id": aid, "aid": aid, "timestamp": row["timestamp"]}
        for action in ACTIONS:
            rows[aid][f"{action}Num"] = row[f"{action}Num"]
            rows[aid][f"{action}UidList"] = sorted(row[f"{action}UidList"])
    return rows


def article_categories(dbs):
    """{aid: category}, read from a server that holds every article."""
    source = catalog.article_sites(None)[0]
    return {a["aid"]: a["category"] for a in dbs[source].article.find({}, {"aid": 1, "category": 1})}


def write(dbs, rows, categories):
    """Writes each row to the servers of its article, and removes rows that should not be there.

    Returns {server: (rows written, stale rows removed)} and the aids of reads whose
    article does not exist.
    """
    per_server = defaultdict(list)
    unknown = []
    for aid, row in rows.items():
        if aid not in categories:
            unknown.append(aid)
            continue
        for server in catalog.be_read_sites(categories[aid]):
            per_server[server].append(row)

    summary = {}
    for server, db in dbs.items():
        docs = per_server.get(server, [])
        for start in range(0, len(docs), BATCH):
            db.be_read.bulk_write(
                [ReplaceOne({"_id": d["_id"]}, d, upsert=True) for d in docs[start:start + BATCH]],
                ordered=False,
            )
        stale = db.be_read.delete_many({"_id": {"$nin": [d["_id"] for d in docs]}}).deleted_count
        summary[server] = (len(docs), stale)
    return summary, sorted(unknown)


def run(dbs):
    """Recomputes the whole Be-Read table. Returns the same summary as `write`."""
    return write(dbs, compute(dbs), article_categories(dbs))
