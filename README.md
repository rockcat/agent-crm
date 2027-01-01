# Minimal Agent CRM

## Run with Docker

```sh
docker compose up -d --build
```

The UI is available at `http://localhost:3873/`, the REST API at
`http://localhost:3873/api/contacts`, and MCP at
`http://localhost:3873/mcp`. The port is published on localhost only.
There is no authentication: anyone who can reach the server can read and
change CRM data. Only expose it to trusted users and networks.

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

The web server listens on port 3873 on every network interface. Set `CRM_PORT`
to change the port (`0` picks a free one, printed at startup) and `CRM_HOST` to
restrict the address, for example `CRM_HOST=127.0.0.1`.

The UI uses relative URLs, so a reverse proxy can serve it under a path prefix.
The proxy must strip the prefix and redirect `/crm` to `/crm/`.

`npm start` and `npm run mcp:stdio` can share one database file. On SIGTERM or
SIGINT, and when the stdio server's stdin closes, the database is closed; the
last process to close it writes the WAL back into the database file. Windows
kills a process on SIGTERM without running this, so there stop the web server
first and then close the stdio server's stdin.

Contact upserts match existing contacts by email. A new contact gets the first
configured status; omitting status on an update preserves its current status. Company
names are matched exactly and existing matches are reused. Existing duplicate
company records are not automatically merged.

The contact list can be filtered by status and sorted by surname or last
activity. Surname sorting uses the final word of the name; last activity is the
most recent logged interaction, with contacts without activity listed last.
Search, status filtering and sorting are applied before the 50-contact limit.

Email verification is a manually maintained flag, not an email verification
service. Existing contacts start unverified, and changing or clearing an email
resets the flag. When editing a contact, save a changed address before marking
it verified. An already verified address can be marked when creating a contact.
The API accepts `email_verified` as a boolean and returns SQLite's `0` or `1`.

Companies have a name, website, address and sector, shared by all their linked
contacts. Browse and edit them in the UI's Companies view, or use
`GET /api/companies?q=`, `GET /api/companies/:id`, `POST /api/companies` and
`PATCH /api/companies/:id`. A `PATCH` changes only the fields sent, and `null`
clears one. Sector uses the existing `industry` database column, and
`PATCH /api/companies/:id/sector` still works.

`DELETE /api/contacts/:id` deletes a contact with all their deals and activity.
`DELETE /api/companies/:id` works only for a company without contacts. Both are
in the UI, but not available to agents over MCP.

Campaigns track marketing activity. Each has a name and a focus: `individual`
campaigns have contacts as members and `organisation` campaigns have companies.
The focus can only change while a campaign has no members. Contact and company
details include the campaigns they are in. Over REST, use `/api/campaigns`,
`/api/campaigns/:id`, `POST /api/campaigns/:id/members` with
`{"member_ids":[...]}` and `DELETE /api/campaigns/:id/members/:memberId`. Agents
can do all of this over MCP except delete a campaign.

Contact statuses are configurable with the Statuses button in the Contacts view.
Names are matched ignoring case. Renaming a status updates its contacts, and
deleting one that is in use needs a replacement. Over REST, use
`/api/statuses`, `/api/statuses/:id` (with `?replacement_id=` on `DELETE`) and
`PUT /api/statuses/order` with `{"ids":[...]}`. Agents can list statuses over
MCP but not change them.
`GET /api/deals` returns deals in the new, qualified, and proposal stages.
On startup, existing databases are updated to add new columns and tables; back
up the database directory before upgrading.

Run the regression tests with `npm test`.
