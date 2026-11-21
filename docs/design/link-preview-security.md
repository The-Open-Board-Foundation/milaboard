# Link preview request boundary

The authenticated `POST /api/link-preview` endpoint fetches a public web page
to read a small set of metadata fields. It does not fetch an image, icon,
embed, or media file. It does not run page scripts or return remote HTML.

The request accepts one `url` string and has an 8 KiB JSON body limit. It
requires an active session and same-origin POST checks. The endpoint limits
each account to 30 requests per minute, with at most two active requests per
account and eight active requests across the server. Request counts and active
slots are held in bounded in-memory maps.

Only HTTP and HTTPS URLs on their standard ports are accepted. URLs with
credentials, local names, reserved suffixes, or non-public IP addresses are
rejected. DNS A and AAAA answers must all be public. The HTTP request connects
directly to a validated address. It sends the original hostname in the Host
header and uses that hostname for normal TLS verification. This prevents a
second DNS lookup between validation and connection.

Redirects are followed manually, up to three. Each redirect target gets the
same URL and DNS checks. HTTPS redirects cannot downgrade to HTTP. The total
request deadline is ten seconds, including DNS and metadata asset validation.
The service limits response headers to 16 KiB and HTML to 1 MiB. It requests
identity encoding and rejects compressed responses. For recognized YouTube
and Vimeo URLs, it first requests JSON from the provider's fixed oEmbed host.
The JSON body limit is 64 KiB. It uses the same total deadline, DNS checks,
direct connection to a pinned public address, TLS verification, redirect limit,
and HTTPS downgrade protection as the HTML request. Provider redirects must
remain on the exact configured provider host. Only `application/json` is
accepted for this request.

The service reads provider title, thumbnail URL, and dimensions, but discards
the returned HTML. It validates and stores only a strict normalized descriptor
with provider, video ID, and bounded dimensions; Vimeo may also have a bounded
unlisted hash. The shared helper builds fixed YouTube or Vimeo embed URLs from
that descriptor. It does not store arbitrary HTML or an embed URL. YouTube
uses a normalized 480×270 player frame. Vimeo uses
the dimensions suggested by its successful oEmbed response. If provider lookup
fails or returns invalid data, the service falls back to generic HTML metadata
within the remaining deadline. It does not mark an item as embeddable from its
URL alone.

Generic responses are limited to HTML and XHTML. The parser reads title,
description, site name, image, and icon metadata. If the page has no metadata
description, it uses the first visible paragraph with text outside links. It
ignores script, style, template, navigation, header, footer, and hidden
content. Asset links are returned only when their
resolved URLs and DNS addresses are public; assets are not downloaded.
Returned text and URLs have fixed length bounds.

The preview response is not stored in a server cache. The client saves the
returned metadata through its normal versioned board operation. Failures
return a bounded error and do not expose the remote response body. Preview
asset proxying and local media fetching are not implemented. For valid `RICH`
media, the client builds a fixed provider URL and mounts an iframe only after
the user clicks Play. Static preview and Trash views do not mount an iframe.
The iframe uses a restrictive sandbox and strict referrer policy. Static-file
CSP permits frames only from `https://www.youtube.com` and
`https://player.vimeo.com`.
