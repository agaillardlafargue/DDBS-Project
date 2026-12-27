"""Fragmentation catalog: which server holds which rows.

Shared by the loader, the aggregation jobs and the query router, so that they all
agree on where data lives.
"""

import os

DB_NAME = "ddbs"

# Addresses inside the Docker network. From the host, use localhost:27017 and localhost:27018.
SITES = {
    "dbms1": os.environ.get("DBMS1_URI", "mongodb://mongo-dbms1:27017/?directConnection=true"),
    "dbms2": os.environ.get("DBMS2_URI", "mongodb://mongo-dbms2:27017/?directConnection=true"),
}

SERVERS = list(SITES)

REGION_SITE = {"Beijing": "dbms1", "Hong Kong": "dbms2"}
CATEGORY_SITES = {"science": ["dbms1", "dbms2"], "technology": ["dbms2"]}
GRANULARITY_SITE = {"daily": "dbms1", "weekly": "dbms2", "monthly": "dbms2"}


def user_sites(region=None):
    """User: fragmented by region, no replica. Without a region: every server."""
    if region is None:
        return SERVERS
    return [REGION_SITE[region]]


def article_sites(category=None):
    """Article: fragmented by category, science replicated on both servers.

    Without a category: the servers that hold the articles of every category.
    """
    if category is None:
        return [s for s in SERVERS if all(s in sites for sites in CATEGORY_SITES.values())]
    return CATEGORY_SITES[category]


def read_sites(user_site):
    """Read: derived fragmentation, stored on the server of its user, no replica."""
    return [user_site]


def be_read_sites(category):
    """Be-Read: same placement as the article it describes."""
    return CATEGORY_SITES[category]


def rank_sites(granularity):
    """Popular-Rank: daily on DBMS1, weekly and monthly on DBMS2."""
    return [GRANULARITY_SITE[granularity]]
