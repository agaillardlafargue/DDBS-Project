// Creates the collections, validators and indexes of one DBMS server.
//
// Run with scripts/init-schema.sh, which defines SITE ("dbms1" or "dbms2") before this file.
// Safe to run again: existing collections get their validator updated, indexes are kept.

if (typeof SITE === "undefined" || !["dbms1", "dbms2"].includes(SITE)) {
  throw new Error('SITE must be defined as "dbms1" or "dbms2" before running init.js');
}

const DB_NAME = "ddbs";
const ddbs = db.getSiblingDB(DB_NAME);

// Fragment predicates: each server only accepts the rows it is supposed to hold.
const FRAGMENT = {
  dbms1: { region: ["Beijing"], category: ["science"], granularity: ["daily"] },
  dbms2: { region: ["Hong Kong"], category: ["science", "technology"], granularity: ["weekly", "monthly"] },
}[SITE];

const str = { bsonType: "string" };
const int = { bsonType: ["int", "long"] };
const bool = { bsonType: "bool" };
const strList = { bsonType: "array", items: { bsonType: "string" } };

function schema(properties) {
  return { $jsonSchema: { bsonType: "object", required: Object.keys(properties), properties } };
}

const COLLECTIONS = {
  user: {
    validator: schema({
      _id: str, timestamp: int, uid: str, name: str, gender: str, email: str, phone: str,
      dept: str, grade: str, language: str,
      region: { enum: FRAGMENT.region },
      role: str, preferTags: str, obtainedCredits: int,
    }),
    indexes: [
      { key: { uid: 1 }, name: "uid_unique", unique: true },
      { key: { name: 1 }, name: "name" },
    ],
  },

  article: {
    validator: schema({
      _id: str, timestamp: int, aid: str, title: str,
      category: { enum: FRAGMENT.category },
      abstract: str, articleTags: str, authors: str, language: str,
      text: str, image: strList, video: strList,
    }),
    indexes: [
      { key: { aid: 1 }, name: "aid_unique", unique: true },
      { key: { category: 1 }, name: "category" },
      { key: { timestamp: 1, _id: 1 }, name: "timestamp_id" },
    ],
  },

  // Placement of a read depends on its user's region, which a validator cannot check.
  // The loader and the router enforce it.
  read: {
    validator: schema({
      _id: str, timestamp: int, uid: str, aid: str, readTimeLength: int,
      agreeOrNot: bool, commentOrNot: bool, commentDetail: str, shareOrNot: bool,
    }),
    indexes: [
      { key: { uid: 1, timestamp: 1 }, name: "uid_timestamp" },
      { key: { aid: 1 }, name: "aid" },
      // The router sorts by timestamp, then _id. Without _id here, MongoDB would sort all the reads.
      { key: { timestamp: 1, _id: 1 }, name: "timestamp_id" },
    ],
  },

  // _id is the aid. Placement follows the article's category, enforced by the writer.
  be_read: {
    validator: schema({
      _id: str, timestamp: int, aid: str,
      readNum: int, readUidList: strList,
      commentNum: int, commentUidList: strList,
      agreeNum: int, agreeUidList: strList,
      shareNum: int, shareUidList: strList,
    }),
    indexes: [],
  },

  // _id is "<granularity>:<period start>", such as "daily:2017-09-25".
  popular_rank: {
    validator: schema({
      _id: str, timestamp: int,
      temporalGranularity: { enum: FRAGMENT.granularity },
      articleAidList: { bsonType: "array", maxItems: 5, items: { bsonType: "string" } },
    }),
    indexes: [
      { key: { temporalGranularity: 1, timestamp: 1 }, name: "granularity_timestamp", unique: true },
    ],
  },
};

const existing = new Set(ddbs.getCollectionNames());

for (const [name, spec] of Object.entries(COLLECTIONS)) {
  const options = { validator: spec.validator, validationLevel: "strict", validationAction: "error" };
  if (existing.has(name)) {
    ddbs.runCommand({ collMod: name, ...options });
  } else {
    ddbs.createCollection(name, options);
  }
  const dropped = syncIndexes(ddbs.getCollection(name), spec.indexes);
  const note = dropped.length > 0 ? `, dropped indexes: ${dropped.join(", ")}` : "";
  print(`${SITE}: ${name} ready (${existing.has(name) ? "updated" : "created"}${note})`);
}

// Makes the collection's indexes match the list exactly: drops indexes that are no longer
// listed, or whose keys or uniqueness changed, then creates the missing ones.
// This file is the only place that defines indexes, so anything else is left over.
function syncIndexes(collection, wanted) {
  const wantedByName = new Map(wanted.map((index) => [index.name, index]));
  const dropped = [];
  for (const current of collection.getIndexes()) {
    if (current.name === "_id_") continue;
    const target = wantedByName.get(current.name);
    const same = target
      && JSON.stringify(current.key) === JSON.stringify(target.key)
      && Boolean(current.unique) === Boolean(target.unique);
    if (!same) {
      collection.dropIndex(current.name);
      dropped.push(current.name);
    }
  }
  for (const { key, ...indexOptions } of wanted) {
    collection.createIndex(key, indexOptions);
  }
  return dropped;
}
