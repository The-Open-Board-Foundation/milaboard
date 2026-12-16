# Public sharing options

Each active public link has a welcome message, a view count, and an embed
setting. Only the board owner can change these settings or see the count. The
welcome message is plain text. It can contain up to 500 Unicode code points.
An empty message removes it. Descendant boards use the public root's message
and embed setting. Revoking a link resets all three values for the next link.

## Views

The public viewer reports a view after it renders a board. It reports once per
visit. Embeds, file detail visits, API reads, and owner previews add no views. The server checks the current link, board scope, and password session
before counting a report. It stores one aggregate count per link. It stores no
visitor identifiers or IP addresses. A per-link rate limit can omit some
reports. The count is approximate and does not measure unique visitors or
distinguish reports made by scripts.

The public viewer rechecks access every 30 seconds while the tab is visible.
If the link no longer grants access, the viewer clears the board. If a password
is required again, it locks the board and asks the visitor to unlock it.

## Embedding

Embedding starts off. It requires an active public link without password
protection. Setting a password turns embedding off. Removing the password
allows the owner to opt in again.

Only `/embed/<token>` can be framed. It allows pages from the same origin and
HTTPS sites. In development it also allows HTTP on localhost and 127.0.0.1.
Use the Bun server with a built frontend for local embed checks. A proxy must
preserve the embed response headers. Regular public pages, APIs, previews,
and files keep their normal frame restrictions. The embed page uses
`no-store` and `no-referrer`.

## Storage and restores

Milaboard stores these settings in `integrations.sqlite` without a core
database migration. It binds them to the board, a token digest, and the
current database epoch. A restart keeps them. Permanent board or account
deletion removes the records.

Managed backups do not include the integration database. A successful managed
restore starts a new epoch, which clears these settings and disables existing
embeds. A failed restore keeps the previous epoch and settings. For a manual
restore, clear the public link presentation records with the service stopped
before making the restored database available.
