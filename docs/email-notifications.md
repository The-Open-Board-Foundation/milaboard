# Email notifications

Milaboard can send email for mentions, task assignments, task reminders, and
shared board changes. The in-app inbox remains available. To use email,
configure SMTP and the public origin as described in [Password reset](password-reset.md).

All four preferences start off. The user must verify the address on their
signed-in account before they can enable delivery. Milaboard sends an eight-digit
code to that address. The code expires after 10 minutes or five incorrect
attempts. A request replaces the previous code. Requests are at least one minute
apart. Changing the account address clears verification and preferences.
Deleting the account removes its email settings and delivery records.

## Delivery

The worker uses recent unread inbox events that occurred after the user enabled
each preference. Only reminders scheduled to fire after opt-in are eligible.
The worker checks the current address, account lock, board access, board mute,
read state, and latest board revision before submission. It sends a generic
message with a link to the configured Milaboard origin. Email does not include
board content, titles, people, or board links.

Milaboard sends at most one alert per account per worker tick. It checks up to
32 recent unread events per category. Events expire after 10 minutes.
For each recipient and board, changes during the five minutes after a successful
submission are coalesced into the latest unread revision. Reading the revision
during this interval can suppress the follow-up. Other categories have separate
delivery records and do not use the board change interval.

A clear temporary SMTP failure can cause up to two retries, after 30 seconds
and then 60 seconds. If the result is uncertain, Milaboard does not retry that
event. An SMTP acceptance confirms submission to the relay. The relay determines
whether the message reaches the inbox. Under sustained load, during outages, or
if the service stops during submission, some alerts can expire or be missed.

Verification and delivery records are in the server-owned
`integrations.sqlite` database. They are outside board exports and the core
database schema. When restoring an older account database, use the matching
integration database or clear its notification email state with the service
stopped. This prevents restored addresses or preferences from using a
verification or delivery record from a different point in time.
