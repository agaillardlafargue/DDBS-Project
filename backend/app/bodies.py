"""JSON bodies of inserts and updates.

Unknown fields are rejected. This also protects `region`, `category`, `uid` and
`aid`, which are absent from the update bodies: changing them would move rows
between servers.
"""

from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .params import Category, Region

Text = Annotated[str, Field(min_length=1)]
Number = Annotated[int, Field(ge=0, le=2**31 - 1)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class NewUser(Body):
    name: Text
    gender: Text
    email: Text
    phone: Text
    dept: Text
    grade: Text
    language: Text
    region: Region
    role: Text
    preferTags: Text
    obtainedCredits: Number = 0


class NewArticle(Body):
    title: Text
    category: Category
    abstract: Text
    articleTags: Text
    authors: Text
    language: Text
    text: str = ""
    image: list[str] = []
    video: list[str] = []


class NewRead(Body):
    uid: Text
    aid: Text
    readTimeLength: Number
    agreeOrNot: bool = False
    commentOrNot: bool = False
    commentDetail: str = ""
    shareOrNot: bool = False


class Changes(Body):
    """Only the fields that are sent are changed."""

    @model_validator(mode="after")
    def check_not_empty(self) -> Self:
        if not self.changes():
            raise ValueError("nothing to change")
        return self

    def changes(self) -> dict:
        return self.model_dump(exclude_none=True)


class UserChanges(Changes):
    name: Text | None = None
    gender: Text | None = None
    email: Text | None = None
    phone: Text | None = None
    dept: Text | None = None
    grade: Text | None = None
    language: Text | None = None
    role: Text | None = None
    preferTags: Text | None = None
    obtainedCredits: Number | None = None


class ArticleChanges(Changes):
    title: Text | None = None
    abstract: Text | None = None
    articleTags: Text | None = None
    authors: Text | None = None
    language: Text | None = None
    text: str | None = None
    image: list[str] | None = None
    video: list[str] | None = None
