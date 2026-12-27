"""Query parameters of the API. All filters are exact matches, combined with AND."""

from datetime import date as Date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from ddbs.catalog import CATEGORY_SITES, GRANULARITY_SITE, REGION_SITE

from .router import Page

Region = Literal[*REGION_SITE]
Category = Literal[*CATEGORY_SITES]
Granularity = Literal[*GRANULARITY_SITE]


class PageParams(BaseModel):
    # Reject unknown parameters: a misspelled filter would otherwise be ignored.
    model_config = ConfigDict(extra="forbid")

    order: Literal["asc", "desc"] = "asc"
    offset: int = Field(0, ge=0, le=100_000)
    limit: int = Field(20, ge=1, le=100)

    def page(self) -> Page:
        return Page(self.sort, self.order == "desc", self.offset, self.limit)

    def pick(self, *fields: str) -> dict:
        """The given filters, without those that are not set."""
        return {f: v for f in fields if (v := getattr(self, f)) is not None}


class UserParams(PageParams):
    sort: Literal["timestamp", "name", "obtainedCredits"] = "timestamp"
    region: Region | None = None
    uid: str | None = None
    name: str | None = None
    gender: str | None = None
    dept: str | None = None
    grade: str | None = None
    language: str | None = None
    role: str | None = None

    def user_filters(self) -> dict:
        return self.pick(
            "region", "uid", "name", "gender", "dept", "grade", "language", "role"
        )


class ArticleParams(PageParams):
    sort: Literal["timestamp", "title"] = "timestamp"
    category: Category | None = None
    aid: str | None = None
    title: str | None = None
    articleTags: str | None = None
    authors: str | None = None
    language: str | None = None

    def article_filters(self) -> dict:
        return self.pick(
            "category", "aid", "title", "articleTags", "authors", "language"
        )


class ReadParams(PageParams):
    sort: Literal["timestamp", "readTimeLength"] = "timestamp"
    region: Region | None = Field(None, description="Region of the user")
    uid: str | None = None
    aid: str | None = None
    agreeOrNot: bool | None = None
    commentOrNot: bool | None = None
    shareOrNot: bool | None = None
    since: int | None = Field(None, description="First timestamp, in ms, included")
    until: int | None = Field(None, description="Last timestamp, in ms, excluded")

    def read_filters(self) -> dict:
        filters = self.pick("uid", "aid", "agreeOrNot", "commentOrNot", "shareOrNot")
        period = {}
        if self.since is not None:
            period["$gte"] = self.since
        if self.until is not None:
            period["$lt"] = self.until
        return filters | ({"timestamp": period} if period else {})


class UserReadParams(ReadParams):
    gender: str | None = None
    dept: str | None = None
    grade: str | None = None
    role: str | None = None
    userLanguage: str | None = None

    def user_filters(self) -> dict:
        filters = self.pick("gender", "dept", "grade", "role")
        if self.userLanguage is not None:
            filters["language"] = self.userLanguage
        return filters


class UserReadArticleParams(UserReadParams):
    category: Category | None = None
    articleTags: str | None = None
    authors: str | None = None
    articleLanguage: str | None = None

    def article_filters(self) -> dict:
        filters = self.pick("category", "articleTags", "authors")
        if self.articleLanguage is not None:
            filters["language"] = self.articleLanguage
        return filters


class TopParams(BaseModel):
    model_config = ConfigDict(extra="forbid")

    granularity: Granularity
    # Any day of the period. Without it: the latest period.
    date: Date | None = None
