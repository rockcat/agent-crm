# Minimal Agent CRM

## Run with Docker

```sh
docker compose up -d --build
```

The REST API is available at `http://localhost:3873/api/contacts` and MCP at
`http://localhost:3873/mcp`. The port is published on localhost only.

SQLite stores its database and WAL files in the host's `data` directory.
They survive container restarts, rebuilds, and removal. Back up this directory
regularly; container persistence is not a backup.

To use an existing local database, stop any running instance first, then copy
`crm.db` and any accompanying `crm.db-wal` and `crm.db-shm` files into `data`
before starting Docker. Do not copy a live SQLite database.

To stop the container, run `docker compose down`. The `data` directory is not
removed.

## Run locally

Use Node.js 24 and run `npm ci` followed by `npm start`. By default the database
is `crm.db` in the current directory; set `CRM_DB_PATH` to use another path.

Contact upserts match existing contacts by email. A new contact defaults to
`lead`; omitting status on an update preserves its current status. Company
names are matched exactly and existing matches are reused. Existing duplicate
company records are not automatically merged.

Run the regression tests with `npm test`.
