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
identity encoding and rejects compressed responses. Only HTML and XHTML
responses are parsed. The parser reads title, description, site name, image,
and icon metadata. If the page has no metadata description, it uses the first
visible paragraph with text outside links. It ignores script, style, template,
navigation, header, footer, and hidden content. This fallback is based on
observed behavior; the native description-selection algorithm is not known.
Asset links are returned only when their resolved URLs and DNS addresses are
public; assets are not downloaded. Returned text and URLs have fixed length
bounds.

The preview response is not stored in a server cache. The client saves the
returned metadata through its normal versioned board operation. Failures
return a bounded error and do not expose the remote response body. oEmbed,
media metadata, and preview asset proxying are not implemented.
