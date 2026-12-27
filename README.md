# Distributed Data Center for News-Reading Data

Stores and queries users, articles and reading records across two MongoDB servers, with Redis caches, media files in HDFS and a web interface.

The [system manual](docs/manual.pdf) explains installation, configuration, the web interface, the API and troubleshooting in detail.

## Requirements

- Linux with Git, Docker and Docker Compose v2
- 16 GB of memory
- 5 GB of free disk for a small dataset, 40 GB for the full 10G one
- Free ports: 8000, 27017, 27018, 6379, 6380, 9870, 14000

There is no login: run it on a trusted network only.

## Install

```bash
git clone https://github.com/agaillardlafargue/DDBS-Project.git
cd DDBS-Project
cp .env.example .env
docker compose up -d --wait     # the first start takes several minutes
scripts/init-schema.sh          # creates the tables
```

## Load the data

1. Generate the dataset with the course's `genTable_mongoDB10G.py`, run from the folder holding `bbc_news_texts/`, `image/` and `video/` (it needs Python 3 with `numpy` and `Pillow`). For a small dataset, first set `USERS_NUM` and `ARTICLES_NUM` to 100, `READS_NUM` to 10000, and replace `i*10000` with `i*1000000`.
2. In `.env`, set `DATASET_DIR` to that folder. For the full dataset, also set `HDFS_REPLICATION=1`.
3. Load it:

```bash
docker compose up -d --wait
docker compose run --rm tools python -m ddbs.load /dataset              # users, articles, reads, rankings
docker compose run --rm tools python -m ddbs.media /dataset/articles    # texts, images, videos
docker compose restart app
```

To load another dataset, add `--reset` to the `ddbs.load` command: it deletes all rows first.

## Use

- Web interface: <http://localhost:8000>
- API: <http://localhost:8000/docs>
- HDFS: <http://localhost:9870>

## Stop

```bash
docker compose stop         # keeps the data; start again with: docker compose up -d --wait
docker compose down -v      # removes everything, data included
```
