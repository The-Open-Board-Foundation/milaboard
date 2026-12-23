// The admin page is one self-contained document. It builds all dynamic content
// with textContent, so values from the database are never parsed as HTML.
export const adminPage = (prefix: '' | '/admin') => String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Milaboard admin</title>
<style>
/* Values match the base colors in src/frontend/styles.css. Update both together. */
:root { color-scheme: light dark; --bg:#f7f7f7; --panel:#fff; --text:#323b4a; --muted:#8b949e; --line:#e2e5e9; --accent:#ff5a2a; --danger:#c73c31; --ok:#57c96a; }
@media (prefers-color-scheme: dark) { :root { --bg:#292929; --panel:#333333; --text:#f0f0f0; --muted:#b3b3b3; --line:#4a4a4a; --accent:#ff5a2a; --danger:#ff8f75; --ok:#57c96a; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.45 system-ui, sans-serif; }
main { max-width:1100px; margin:0 auto; padding:24px 16px 64px; }
.layout { display:grid; grid-template-columns:180px minmax(0,1fr); gap:16px; align-items:start; }
nav { display:flex; flex-direction:column; gap:4px; position:sticky; top:16px; }
nav a { display:flex; justify-content:space-between; gap:8px; padding:8px 10px; border-radius:6px; color:var(--text); text-decoration:none; }
nav a:hover { background:var(--panel); }
nav a.active { background:var(--panel); border:1px solid var(--line); font-weight:600; padding:7px 9px; }
nav .count { color:var(--muted); font-weight:400; }
@media (max-width:700px) { .layout { grid-template-columns:minmax(0,1fr); } nav { flex-direction:row; flex-wrap:wrap; position:static; } }
header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:20px; }
h1 { font-size:20px; margin:0; }
h2 { font-size:15px; margin:0 0 12px; }
section { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:16px; margin-bottom:16px; }
button, input, select, textarea { font:inherit; color:inherit; }
input, select, textarea { background:var(--bg); border:1px solid var(--line); border-radius:6px; padding:7px 9px; min-width:0; }
button { background:var(--accent); color:#fff; border:0; border-radius:6px; padding:7px 12px; cursor:pointer; font-weight:600; }
button.quiet { background:transparent; color:var(--text); border:1px solid var(--line); }
button.danger { background:transparent; color:var(--danger); border:1px solid var(--danger); }
button:disabled { opacity:.5; cursor:default; }
.row { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.grow { flex:1 1 160px; }
table { width:100%; border-collapse:collapse; }
th, td { text-align:left; padding:8px 6px; border-top:1px solid var(--line); vertical-align:middle; }
th { color:var(--muted); font-weight:600; border-top:0; font-size:12px; }
.scroll { overflow-x:auto; }
.muted { color:var(--muted); }
.tag { display:inline-block; border:1px solid var(--line); border-radius:99px; padding:0 8px; font-size:12px; }
.tag.bad { color:var(--danger); border-color:var(--danger); }
code { font:13px ui-monospace, monospace; user-select:all; }
#toast { position:fixed; left:50%; bottom:20px; transform:translateX(-50%); background:var(--text); color:var(--bg); padding:9px 14px; border-radius:6px; opacity:0; pointer-events:none; transition:opacity .15s; max-width:90vw; }
#toast.show { opacity:1; }
#login { max-width:340px; margin:18vh auto 0; }
.hidden { display:none !important; }
#restoring:not(.hidden) { display:flex !important; }
label.choice { display:flex; gap:8px; align-items:flex-start; padding:6px 0; cursor:pointer; }
label.choice input { margin-top:3px; }
</style>
</head>
<body>
<main>
  <section id="login" class="hidden">
    <h2>Milaboard admin</h2>
    <form id="login-form" class="row">
      <input id="login-email" class="grow" type="email" autocomplete="username" placeholder="Admin email" style="flex-basis:100%">
      <input id="login-password" class="grow" type="password" autocomplete="current-password" placeholder="Password" required>
      <button type="submit">Sign in</button>
    </form>
    <p class="muted">${prefix ? 'Use the email and password of your current admin account.' : 'Leave the email empty to use the operator password from the server settings.'}</p>
  </section>

  <div id="app" class="hidden">
    <header>
      <h1>Milaboard admin</h1>
      <div class="row"><span class="muted" id="who"></span><button id="logout" class="quiet" type="button">Sign out</button></div>
    </header>

    <div class="layout">
    <nav id="nav" aria-label="Sections">
      <a href="#/users" data-tab="users">Users <span class="count" id="nav-users"></span></a>
      <a href="#/registration" data-tab="registration">Registration <span class="count" id="nav-mode"></span></a>
      <a href="#/backups" data-tab="backups">Backups <span class="count" id="nav-backups"></span></a>
      <a href="#/integrations" data-tab="integrations">Integrations <span class="count" id="nav-github"></span></a>
      <a href="#/reports" data-tab="reports">Public reports</a>
      <a href="#/audit" data-tab="audit">Audit log</a>
      <a href="#/about" data-tab="about">About</a>
    </nav>
    <div>
    <div data-pane="registration" class="hidden">
    <section>
      <h2>Registration</h2>
      <div id="modes"></div>
      <p class="muted" id="mode-note"></p>
    </section>

    <section>
      <h2>Registration codes</h2>
      <form id="code-form" class="row">
        <input id="code-label" class="grow" placeholder="Label (optional)" maxlength="80">
        <input id="code-uses" type="number" min="1" max="100000" placeholder="Max uses" style="width:110px">
        <input id="code-days" type="number" min="1" max="3650" placeholder="Valid days" style="width:110px">
        <button type="submit">Create code</button>
      </form>
      <p class="muted">Leave uses or days empty for no limit. Codes only matter while registration is set to "Code only".</p>
      <div class="scroll"><table><thead><tr><th>Code</th><th>Label</th><th>Used</th><th>Expires</th><th></th></tr></thead><tbody id="codes"></tbody></table></div>
      <p id="codes-empty" class="muted hidden">No codes yet.</p>
    </section>
    </div>

    <div data-pane="users" class="hidden">
    <section>
      <h2>Users <span class="muted" id="user-count"></span></h2>
      <form id="user-form" class="row">
        <input id="u-first" placeholder="First name" maxlength="50" required style="width:130px">
        <input id="u-last" placeholder="Last name" maxlength="50" style="width:130px">
        <input id="u-email" class="grow" type="email" placeholder="Email" maxlength="254" required>
        <input id="u-pass" class="grow" type="text" placeholder="Password (12+ characters)" minlength="12" maxlength="128" required autocomplete="off">
        <button type="submit">Add user</button>
      </form>
      <p><input id="user-search" type="search" placeholder="Search by name or email" style="width:100%"></p>
      <div class="scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Boards</th><th>Sessions</th><th>Created</th><th></th></tr></thead><tbody id="users"></tbody></table></div>
      <p id="users-empty" class="muted hidden">No users match.</p>
    </section>
    </div>

    <div data-pane="user" class="hidden">
      <p><a href="#/users">&larr; All users</a></p>
      <section>
        <h2 id="d-title">User</h2>
        <p id="d-tags" class="row"></p>
        <form id="d-form" class="row">
          <input id="d-first" placeholder="First name" maxlength="50" required style="width:140px">
          <input id="d-last" placeholder="Last name" maxlength="50" style="width:140px">
          <input id="d-email" class="grow" type="email" placeholder="Email" maxlength="254" required>
          <button type="submit">Save</button>
        </form>
        <p class="muted" id="d-meta"></p>
      </section>
      <section>
        <h2>Account actions</h2>
        <div class="row" id="d-actions"></div>
      </section>
      <section>
        <h2>Sign-in methods</h2>
        <p class="muted">Password sign-in is always available. Linked providers are listed here.</p>
        <div id="d-identities"></div>
      </section>
      <section>
        <h2>Sessions <span class="muted" id="d-session-count"></span></h2>
        <div class="scroll"><table><thead><tr><th>Started</th><th>Expires</th><th>ID</th><th></th></tr></thead><tbody id="d-sessions"></tbody></table></div>
        <p id="d-sessions-empty" class="muted hidden">No active sessions.</p>
      </section>
      <section>
        <h2>Storage</h2>
        <p id="d-storage"></p>
      </section>
      <section>
        <h2>Boards <span class="muted" id="d-board-count"></span></h2>
        <div class="scroll"><table><thead><tr><th>Title</th><th>Type</th><th>Members</th><th>Updated</th></tr></thead><tbody id="d-boards"></tbody></table></div>
      </section>
      <section>
        <h2>Shared with this user</h2>
        <div class="scroll"><table><thead><tr><th>Board</th><th>Owner</th><th>Role</th></tr></thead><tbody id="d-shared"></tbody></table></div>
        <p id="d-shared-empty" class="muted hidden">No boards are shared with this user.</p>
      </section>
    </div>

    <div data-pane="backups" class="hidden">
      <section>
        <h2>Backups</h2>
        <p id="b-status"></p>
        <p id="b-restore" class="muted"></p>
        <p id="b-warn" class="tag bad hidden"></p>
        <p class="row"><button id="b-run" type="button">Back up now</button><span class="muted" id="b-running"></span></p>
      </section>

      <section>
        <h2>Schedule and storage</h2>
        <form id="b-form">
          <label class="choice"><input type="checkbox" id="b-enabled"><span><strong>Back up automatically</strong></span></label>
          <div class="row" style="margin:8px 0">
            <label>How often <select id="b-frequency">
              <option value="hourly">Every hour</option><option value="6h">Every 6 hours</option><option value="12h">Every 12 hours</option>
              <option value="daily">Every day</option><option value="weekly">Every week</option>
            </select></label>
            <label id="b-weekday-wrap">on <select id="b-weekday">
              <option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option>
              <option value="5">Friday</option><option value="6">Saturday</option><option value="0">Sunday</option>
            </select></label>
            <label id="b-time-wrap">at <input type="time" id="b-time"> <span class="muted">UTC</span></label>
            <label>Keep the newest <input type="number" id="b-keep" min="3" max="365" style="width:80px"> copies</label>
          </div>
          <p class="muted" id="b-dir"></p>

          <label class="choice"><input type="checkbox" id="b-remote"><span><strong>Also upload to cloud storage</strong>
            <div class="muted">Any S3-compatible service: Amazon S3, Backblaze B2, Cloudflare R2, Wasabi, MinIO. Keep a copy somewhere other than this server.</div></span></label>
          <div id="b-remote-fields" class="hidden">
            <div class="row" style="margin:8px 0">
              <input id="b-endpoint" class="grow" placeholder="Endpoint, for example https://s3.eu-central-003.backblazeb2.com" maxlength="200">
              <input id="b-region" placeholder="Region" maxlength="50" style="width:120px">
            </div>
            <div class="row" style="margin:8px 0">
              <input id="b-bucket" class="grow" placeholder="Bucket name" maxlength="63">
              <input id="b-prefix" class="grow" placeholder="Folder (optional)" maxlength="100">
            </div>
            <div class="row" style="margin:8px 0">
              <input id="b-keyid" class="grow" placeholder="Access key ID" maxlength="128" autocomplete="off">
              <input id="b-secret" class="grow" type="password" placeholder="Secret key" maxlength="256" autocomplete="new-password">
            </div>
            <p class="muted">The secret key is stored on the server and is never shown again or put into backups. Leave it empty to keep the saved key.
              This container may not be allowed to connect out. See the documentation if the test fails.</p>
            <p class="row"><button id="b-test" class="quiet" type="button">Test connection</button><button id="b-forget" class="quiet hidden" type="button">Forget saved key</button><span id="b-test-result"></span></p>
          </div>
          <p><button type="submit">Save</button></p>
        </form>
      </section>

      <section>
        <h2>Saved copies <span class="muted" id="b-count"></span></h2>
        <div class="scroll"><table><thead><tr><th>Created</th><th>File</th><th>Size</th><th></th></tr></thead><tbody id="b-archives"></tbody></table></div>
        <p id="b-archives-empty" class="muted hidden">No backups yet.</p>
        <p class="muted" id="b-restore-help"></p>
      </section>

      <section>
        <h2>Recent runs</h2>
        <div class="scroll"><table><thead><tr><th>Started</th><th>Trigger</th><th>Result</th><th>Details</th></tr></thead><tbody id="b-runs"></tbody></table></div>
      </section>
    </div>

    <div data-pane="integrations" class="hidden">
      <section>
        <h2>GitHub integration</h2>
        <p class="muted">Personal access tokens work without setup. Tokens are encrypted with <span id="g-key-source"></span>.
          Changes here apply at once, without a restart. Environment variables take precedence over these settings.</p>
        <p>OAuth callback URL: <code id="g-callback"></code> <button id="g-copy-callback" class="quiet" type="button">Copy</button></p>
        <p>Webhook URL: <code id="g-webhook-url"></code> <button id="g-copy-webhook" class="quiet" type="button">Copy</button></p>
      </section>

      <section>
        <h2>OAuth app <span class="tag" id="g-oauth-source"></span></h2>
        <p class="muted">Create an OAuth app in GitHub under Settings, Developer settings, OAuth Apps. Use the callback URL above as the authorization callback URL.</p>
        <p id="g-oauth-env" class="muted hidden">Set by environment. Change the MILABOARD_GITHUB_* variables to edit these values.</p>
        <form id="g-form">
          <div class="row" style="margin:8px 0">
            <input id="g-client-id" class="grow" placeholder="Client ID" maxlength="200" autocomplete="off">
            <input id="g-client-secret" class="grow" type="password" placeholder="Client secret" maxlength="256" autocomplete="new-password">
            <span id="g-secret-saved" class="tag hidden">Saved</span>
          </div>
          <div class="row" style="margin:8px 0">
            <input id="g-redirect" class="grow" placeholder="Callback URL override (optional)" maxlength="500" autocomplete="off">
          </div>
          <p class="muted">Leave the client secret empty to keep the saved secret. The secret is never shown again.</p>
          <p class="row"><button id="g-save" type="submit">Save</button><button id="g-clear" class="quiet" type="button">Clear</button></p>
        </form>
      </section>

      <section>
        <h2>Webhooks <span class="tag" id="g-webhook-source"></span></h2>
        <p class="muted">In each repository, add a webhook with the webhook URL above, content type application/json, and the Issues and Pull requests events.</p>
        <p id="g-webhook-env" class="muted hidden">Set by environment. Change MILABOARD_GITHUB_WEBHOOK_SECRET to edit this value.</p>
        <form id="g-webhook-form">
          <div class="row" style="margin:8px 0">
            <input id="g-webhook-secret" class="grow" type="password" placeholder="Webhook secret (at least 16 characters)" maxlength="256" autocomplete="new-password">
            <span id="g-webhook-saved" class="tag hidden">Saved</span>
          </div>
          <p id="g-generated" class="hidden">New secret. Copy it into GitHub now. It is not shown again: <code id="g-generated-value"></code></p>
          <p class="row"><button id="g-webhook-save" type="submit">Save</button><button id="g-generate" class="quiet" type="button">Generate</button><button id="g-webhook-clear" class="quiet" type="button">Clear</button></p>
        </form>
      </section>

      <section>
        <h2>Milaboard federation</h2>
        <p class="muted">Use commas to separate domains. An empty allow list permits all domains except blocked domains. Environment settings are read-only.</p>
        <form id="federation-form">
          <label><input id="fed-enabled" type="checkbox"> Enable federation</label>
          <label>Allowed domains<input id="fed-allowed_domains" maxlength="4096"></label>
          <label>Blocked domains<input id="fed-blocked_domains" maxlength="4096"></label>
          <button type="submit" id="fed-save" disabled>Save</button>
        </form>
      </section>
      <section>
        <h2>Google sign-in <span class="tag" id="go-source"></span></h2>
        <p class="muted">Create an OAuth client of type Web application in Google Cloud. Add the callback URL below as an authorized redirect URI.</p>
        <p>Callback URL: <code id="go-callback"></code> <button id="go-copy-callback" class="quiet" type="button">Copy</button></p>
        <p id="go-env" class="muted hidden">Set by environment. Change the MILABOARD_GOOGLE_* variables to edit these values.</p>
        <form id="go-form">
          <div class="row" style="margin:8px 0">
            <input id="go-client-id" class="grow" placeholder="Client ID" maxlength="200" autocomplete="off">
            <input id="go-client-secret" class="grow" type="password" placeholder="Client secret" maxlength="256" autocomplete="new-password">
            <span id="go-secret-saved" class="tag hidden">Saved</span>
          </div>
          <div class="row" style="margin:8px 0">
            <input id="go-redirect" class="grow" placeholder="Callback URL override (optional)" maxlength="500" autocomplete="off">
          </div>
          <p class="muted">Leave the client secret empty to keep the saved secret. The secret is never shown again.</p>
          <p class="row"><button id="go-save" type="submit">Save</button><button id="go-clear" class="quiet" type="button">Clear</button></p>
        </form>
      </section>

      <section>
        <h2>Apple sign-in <span class="tag" id="ap-source"></span></h2>
        <p class="muted">Create a Services ID and a Sign in with Apple key in your Apple Developer account. Apple requires a public HTTPS callback URL.</p>
        <p>Callback URL: <code id="ap-callback"></code> <button id="ap-copy-callback" class="quiet" type="button">Copy</button></p>
        <p id="ap-env" class="muted hidden">Set by environment. Change the MILABOARD_APPLE_* variables to edit these values.</p>
        <form id="ap-form">
          <div class="row" style="margin:8px 0">
            <input id="ap-client-id" class="grow" placeholder="Services ID (client ID)" maxlength="200" autocomplete="off">
            <input id="ap-team-id" placeholder="Team ID" maxlength="10" autocomplete="off">
            <input id="ap-key-id" placeholder="Key ID" maxlength="10" autocomplete="off">
          </div>
          <div class="row" style="margin:8px 0">
            <textarea id="ap-private-key" class="grow" rows="5" placeholder="Private key (paste the PEM text of the .p8 file)" maxlength="8000" autocomplete="off" spellcheck="false"></textarea>
            <span id="ap-key-saved" class="tag hidden">Saved</span>
          </div>
          <div class="row" style="margin:8px 0">
            <input id="ap-redirect" class="grow" placeholder="Callback URL override (optional)" maxlength="500" autocomplete="off">
          </div>
          <p class="muted">Leave the private key empty to keep the saved key. The key is never shown again.</p>
          <p class="row"><button id="ap-save" type="submit">Save</button><button id="ap-clear" class="quiet" type="button">Clear</button></p>
        </form>
      </section>

      <section>
        <h2>Email delivery (SMTP) <span class="tag" id="sm-source"></span></h2>
        <p class="muted">Used for password reset and board invitation emails. Email links need MILABOARD_PUBLIC_ORIGIN.</p>
        <p id="sm-origin" class="muted hidden">MILABOARD_PUBLIC_ORIGIN is not set, so email delivery stays off.</p>
        <p id="sm-env" class="muted hidden">Set by environment. Change the MILABOARD_SMTP_* variables to edit these values.</p>
        <form id="sm-form">
          <div class="row" style="margin:8px 0">
            <input id="sm-host" class="grow" placeholder="Host" maxlength="255" autocomplete="off">
            <input id="sm-port" type="number" min="1" max="65535" placeholder="Port" style="width:90px">
            <select id="sm-tls"><option value="implicit">Implicit TLS</option><option value="starttls">STARTTLS</option></select>
          </div>
          <div class="row" style="margin:8px 0">
            <input id="sm-from" class="grow" placeholder="From address, for example Milaboard &lt;noreply@example.com&gt;" maxlength="320" autocomplete="off">
          </div>
          <div class="row" style="margin:8px 0">
            <input id="sm-user" class="grow" placeholder="Username (optional)" maxlength="320" autocomplete="off">
            <input id="sm-password" class="grow" type="password" placeholder="Password" maxlength="512" autocomplete="new-password">
            <span id="sm-password-saved" class="tag hidden">Saved</span>
          </div>
          <div class="row" style="margin:8px 0">
            <textarea id="sm-tls-ca" class="grow" rows="3" placeholder="CA certificate PEM (optional, for a private CA)" maxlength="32000" autocomplete="off" spellcheck="false"></textarea>
            <span id="sm-ca-saved" class="tag hidden">Saved</span>
          </div>
          <p class="muted">Leave the password and CA certificate empty to keep the saved values.</p>
          <p class="row"><button id="sm-save" type="submit">Save</button><button id="sm-clear" class="quiet" type="button">Clear</button></p>
        </form>
      </section>
    </div>

    <div data-pane="reports" class="hidden">
      <section>
        <h2>Public reports</h2>
        <p><button id="reports-refresh" class="quiet" type="button">Refresh reports</button></p>
        <div class="scroll"><table><thead><tr><th>Board</th><th>Reason</th><th>Reported</th><th>Status</th></tr></thead><tbody id="report-rows"></tbody></table></div>
        <p id="reports-empty" class="muted hidden">No current public link reports.</p>
      </section>
    </div>

    <div data-pane="about" class="hidden">
    <section>
      <h2>About Milaboard</h2>
      <p>Version: <strong id="version"></strong></p>
      <p>Build number: <span id="build-number"></span></p>
      <p>Commit: <code id="commit" style="overflow-wrap:anywhere"></code></p>
      <p>Build date (UTC): <span id="build-date"></span></p>
      <p class="muted">This check asks GitHub for the latest stable release. It does not send build or account details.</p>
      <button id="check-release" type="button">Check for updates</button>
      <p id="release-result" role="status"></p>
    </section>
    </div>

    <div data-pane="audit" class="hidden">
    <section>
      <h2>Audit log</h2>
      <div class="scroll"><table><thead><tr><th>Time</th><th>Who</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody id="audit"></tbody></table></div>
      <p id="audit-empty" class="muted hidden">Nothing recorded yet.</p>
      <p><button id="audit-more" class="quiet hidden" type="button">Load older entries</button></p>
    </section>
    </div>
    </div>
    </div>
  </div>
</main>
<div id="restoring" class="hidden" role="alert" style="position:fixed;inset:0;background:var(--bg);display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;z-index:10">
  <div><h2>Restoring a backup</h2><p class="muted" id="restoring-text">The server restarts now. This page reloads when it is back. Sign in again afterward.</p></div>
</div>
<div id="toast" role="status"></div>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var state = null;

  function toast(message) {
    var el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { el.classList.remove('show'); }, 3500);
  }

  function redirectToAppLogin(response, data) {
    if ('${prefix}' && response.status === 401 && data.code === 'app_session_required') {
      location.replace('/login');
      return true;
    }
    return false;
  }

  function call(method, path, body) {
    return fetch('${prefix}' + path, {
      method: method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (redirectToAppLogin(response, data)) throw new Error('Sign in required.');
        if (response.status === 401 && path !== '/api/login') { showLogin(); throw new Error('Sign in required.'); }
        if (!response.ok) throw new Error(data.error || 'Request failed.');
        return data;
      });
    });
  }

  function run(promise, done) {
    return promise.then(function (data) { if (done) toast(done); return refresh().then(function () { return data; }); })
      .catch(function (error) { toast(error.message); });
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (key === 'text') node.textContent = attrs[key];
      else if (key === 'class') node.className = attrs[key];
      else if (key.indexOf('on') === 0) node.addEventListener(key.slice(2), attrs[key]);
      else node.setAttribute(key, attrs[key]);
    });
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }

  function button(label, cls, onclick) { return el('button', { type: 'button', 'class': cls || 'quiet', text: label, onclick: onclick }); }
  function cell(content) { return el('td', typeof content === 'string' ? { text: content } : {}, typeof content === 'string' ? [] : [content]); }
  function date(value) { return value ? new Date(value.replace(' ', 'T') + (/Z|[+-]\d\d:?\d\d$/.test(value) ? '' : 'Z')).toLocaleString() : '-'; }

  function showLogin() { $('app').classList.add('hidden'); $('login').classList.remove('hidden'); $('login-password').focus(); }
  function showApp() { $('login').classList.add('hidden'); $('app').classList.remove('hidden'); }

  var MODES = [
    ['closed', 'Closed', 'Nobody can register. You add users here.'],
    ['code', 'Code only', 'New users need a valid registration code. Sign-in with Google or Apple cannot create new accounts.'],
    ['open', 'Open', 'Anyone who can reach the sign-in page can register.']
  ];

  function renderModes() {
    var box = $('modes');
    box.textContent = '';
    MODES.forEach(function (mode) {
      var input = el('input', { type: 'radio', name: 'mode', value: mode[0] });
      input.checked = state.registrationMode === mode[0];
      input.addEventListener('change', function () { run(call('PUT', '/api/registration', { mode: mode[0] }), 'Registration set to ' + mode[1].toLowerCase() + '.'); });
      box.appendChild(el('label', { 'class': 'choice' }, [input, el('span', {}, [el('strong', { text: mode[1] }), el('div', { 'class': 'muted', text: mode[2] })])]));
    });
    $('mode-note').textContent = 'The setting applies at once. No restart is needed.';
    $('nav-mode').textContent = state.registrationMode;
  }

  function renderCodes() {
    var body = $('codes');
    body.textContent = '';
    $('codes-empty').classList.toggle('hidden', state.codes.length > 0);
    state.codes.forEach(function (code) {
      var used = code.max_uses === null ? code.uses + ' / unlimited' : code.uses + ' / ' + code.max_uses;
      var dead = (code.max_uses !== null && code.uses >= code.max_uses) || (code.expires_at && new Date(code.expires_at) <= new Date());
      var copy = button('Copy', 'quiet', function () {
        if (navigator.clipboard) navigator.clipboard.writeText(code.code).then(function () { toast('Code copied.'); }, function () { toast('Copy failed. Select the code instead.'); });
      });
      var remove = button('Delete', 'danger', function () {
        if (confirm('Delete code ' + code.code + '?')) run(call('DELETE', '/api/codes/' + encodeURIComponent(code.code)), 'Code deleted.');
      });
      var status = dead ? el('span', { 'class': 'tag bad', text: 'used up or expired' }) : null;
      body.appendChild(el('tr', {}, [
        cell(el('code', { text: code.code })), cell(code.label || '-'), cell(used),
        cell(code.expires_at ? date(code.expires_at) : 'never'),
        cell(el('div', { 'class': 'row' }, [status, copy, remove]))
      ]));
    });
  }

  var TABS = ['users', 'registration', 'backups', 'integrations', 'reports', 'audit', 'about'];

  function route() {
    var parts = (location.hash || '').replace(/^#\/?/, '').split('/');
    if (parts[0] === 'users' && /^[A-Za-z0-9-]{1,64}$/.test(parts[1] || '')) return { tab: 'users', pane: 'user', userId: parts[1] };
    var tab = TABS.indexOf(parts[0]) >= 0 ? parts[0] : 'users';
    return { tab: tab, pane: tab, userId: null };
  }

  function showTab() {
    var r = route();
    var tab = r.tab;
    document.querySelectorAll('[data-pane]').forEach(function (pane) { pane.classList.toggle('hidden', pane.getAttribute('data-pane') !== r.pane); });
    if (r.pane === 'user' && state) loadUser(r.userId);
    if (r.pane === 'backups' && state) loadBackups(true); else stopBackupPoll();
    if (r.pane === 'integrations' && state) loadIntegrations();
    if (r.pane === 'reports' && state) loadReports();
    document.querySelectorAll('nav a').forEach(function (link) {
      var on = link.getAttribute('data-tab') === tab;
      link.classList.toggle('active', on);
      if (on) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    });
  }

  function renderUsers() {
    var body = $('users');
    body.textContent = '';
    var query = $('user-search').value.trim().toLowerCase();
    var shown = state.users.filter(function (user) {
      return !query || (user.first_name + ' ' + (user.last_name || '') + ' ' + user.email).toLowerCase().indexOf(query) >= 0;
    });
    $('user-count').textContent = '(' + state.users.length + ')';
    $('nav-users').textContent = String(state.users.length);
    $('users-empty').classList.toggle('hidden', shown.length > 0);
    shown.forEach(function (user) {
      var name = (user.first_name + ' ' + (user.last_name || '')).trim();
      var actions = el('div', { 'class': 'row' }, [
        user.admin ? el('span', { 'class': 'tag', text: 'admin' }) : null,
        user.locked ? el('span', { 'class': 'tag bad', text: 'locked' }) : null,
        el('a', { href: '#/users/' + user.id, text: 'Manage' })
      ]);
      body.appendChild(el('tr', {}, [cell(name), cell(user.email), cell(String(user.boards)), cell(String(user.sessions)), cell(date(user.created_at)), cell(actions)]));
    });
  }

  var backup = null;
  var backupTimer = null;

  function stopBackupPoll() { if (backupTimer) { clearInterval(backupTimer); backupTimer = null; } }

  var FREQ_LABELS = { hourly: 'every hour', '6h': 'every 6 hours', '12h': 'every 12 hours', daily: 'every day', weekly: 'every week' };

  function fillBackupForm(s) {
    $('b-enabled').checked = s.enabled;
    $('b-frequency').value = s.frequency;
    $('b-weekday').value = String(s.weekday);
    $('b-time').value = s.time;
    $('b-keep').value = s.keep;
    $('b-remote').checked = s.remote.enabled;
    $('b-endpoint').value = s.remote.endpoint;
    $('b-region').value = s.remote.region;
    $('b-bucket').value = s.remote.bucket;
    $('b-prefix').value = s.remote.prefix;
    $('b-keyid').value = s.remote.accessKeyId;
    $('b-secret').value = '';
    $('b-secret').placeholder = s.remote.secretSet ? 'Saved. Leave empty to keep it.' : 'Secret key';
    $('b-forget').classList.toggle('hidden', !s.remote.secretSet);
    syncBackupForm();
  }

  function syncBackupForm() {
    var freq = $('b-frequency').value;
    $('b-time-wrap').classList.toggle('hidden', freq !== 'daily' && freq !== 'weekly');
    $('b-weekday-wrap').classList.toggle('hidden', freq !== 'weekly');
    $('b-remote-fields').classList.toggle('hidden', !$('b-remote').checked);
  }

  function readBackupForm() {
    return {
      enabled: $('b-enabled').checked,
      frequency: $('b-frequency').value,
      time: $('b-time').value || '04:00',
      weekday: Number($('b-weekday').value),
      keep: Number($('b-keep').value),
      remote: {
        enabled: $('b-remote').checked, endpoint: $('b-endpoint').value, region: $('b-region').value,
        bucket: $('b-bucket').value, prefix: $('b-prefix').value, accessKeyId: $('b-keyid').value
      }
    };
  }

  function renderBackups(fillForm) {
    var b = backup, s = b.settings;
    $('nav-backups').textContent = s.enabled ? 'on' : 'off';
    var last = b.runs.filter(function (r) { return r.ok !== null; })[0];
    var text = last
      ? 'Last backup: ' + date(last.finished_at || last.started_at) + (last.ok ? ' (worked)' : ' (failed)') + '. '
      : 'No backup has run yet. ';
    text += s.enabled && b.nextRun ? 'Next: ' + date(b.nextRun) + ', ' + FREQ_LABELS[s.frequency] + '.' : 'Automatic backups are off.';
    $('b-status').textContent = text;
    var warn = $('b-warn');
    var problem = !b.writable ? 'The app cannot write to the backup folder ' + b.dir + '. On the server run: sudo chown 1000:1000 backups' : (last && !last.ok ? 'The last backup failed: ' + last.message : '');
    warn.textContent = problem; warn.classList.toggle('hidden', !problem);
    var lr = b.lastRestore;
    $('b-restore').textContent = lr
      ? 'Last restore: ' + date(lr.at) + ' from ' + lr.archive + (lr.ok ? ' (worked). The data before it is in ' + (lr.safetyBackup || 'a safety backup') + '.' : ' (failed: ' + lr.error + ')')
      : '';
    $('b-restore-help').textContent = b.restoreAvailable
      ? 'Restore replaces all boards, users and uploads with the state of a copy. A safety backup of the current state is made first. Everyone is signed out and the server restarts for about 10 seconds. Panel settings, codes, admin rights and the audit log stay as they are.'
      : 'Restore from this page needs a server that restarts by itself, as the Docker setup does. Run on the server instead: sudo scripts/container-restore.sh backups/FILE';
    $('b-run').disabled = Boolean(b.running || b.maintenance);
    $('b-running').textContent = b.running ? 'A backup is running...' : '';
    $('b-dir').textContent = 'Copies are saved in ' + b.dir + (b.productionDefault ? '' : ' (development mode: automatic backups start turned off).');
    if (fillForm) fillBackupForm(s);

    var archives = $('b-archives'); archives.textContent = '';
    $('b-count').textContent = '(' + b.archives.length + ')';
    $('b-archives-empty').classList.toggle('hidden', b.archives.length > 0);
    b.archives.forEach(function (a) {
      archives.appendChild(el('tr', {}, [cell(date(a.modified)), cell(el('code', { text: a.name })), cell(bytes(a.sizeBytes)),
        cell(el('div', { 'class': 'row' }, [
          el('a', { href: '${prefix}/api/backups/' + encodeURIComponent(a.name) + '/download', text: 'Download' }),
          b.restoreAvailable ? button('Restore', 'quiet', function () { restoreBackup(a); }) : null,
          button('Delete', 'danger', function () {
            if (confirm('Delete ' + a.name + '? This copy cannot be recovered.')) run(call('DELETE', '/api/backups/' + encodeURIComponent(a.name)), 'Copy deleted.').then(function () { return loadBackups(false); });
          })
        ]))]));
    });

    var runs = $('b-runs'); runs.textContent = '';
    b.runs.forEach(function (r) {
      var result = r.ok === null ? 'running' : r.ok ? 'worked' : 'failed';
      runs.appendChild(el('tr', {}, [cell(date(r.started_at)), cell(r.trigger === 'manual' ? 'by ' + r.actor : 'schedule'),
        cell(el('span', { 'class': r.ok === 0 ? 'tag bad' : 'tag', text: result })), cell(r.message || '-')]));
    });

    if (b.running && !backupTimer) backupTimer = setInterval(function () { loadBackups(false); }, 2000);
    if (!b.running) stopBackupPoll();
  }

  function restoreBackup(a) {
    var typed = prompt('Restore ' + a.name + ' (' + date(a.modified) + ')?\n\nThis replaces ALL boards, users and uploads with the state of that copy. Everything changed since then is lost. A safety backup of the current state is made first. Everyone is signed out and the server restarts.\n\nType RESTORE to continue.');
    if (typed === null) return;
    call('POST', '/api/backups/' + encodeURIComponent(a.name) + '/restore', { confirm: typed }).then(function () {
      $('restoring').classList.remove('hidden');
      var seenDown = false, tries = 0;
      var poll = setInterval(function () {
        tries++;
        fetch('${prefix}/api/backups', { cache: 'no-store' }).then(function (response) {
          if (!seenDown && tries <= 6) return;
          if (response.status === 401) {
            return response.json().then(function (data) {
              clearInterval(poll);
              if (!redirectToAppLogin(response, data)) location.reload();
            });
          }
          if (response.ok) { clearInterval(poll); location.reload(); }
        }).catch(function () { seenDown = true; });
        if (tries > 90) { clearInterval(poll); $('restoring-text').textContent = 'The server did not come back in 3 minutes. Check it on the server: docker compose ps and docker compose logs app.'; }
      }, 2000);
    }).catch(function (error) { toast(error.message); });
  }

  function loadBackups(fillForm) {
    return call('GET', '/api/backups').then(function (data) {
      var wasRunning = backup && backup.running;
      backup = data;
      renderBackups(fillForm || !$('b-frequency').value);
      if (wasRunning && !data.running) toast('Backup finished.');
    }).catch(function (error) { if (error.message !== 'Sign in required.') toast(error.message); });
  }

  var detail = null;

  function bytes(n) {
    if (n < 1024) return n + ' B';
    var units = ['KiB', 'MiB', 'GiB', 'TiB'], i = -1;
    do { n = n / 1024; i++; } while (n >= 1024 && i < units.length - 1);
    return n.toFixed(n < 10 ? 1 : 0) + ' ' + units[i];
  }

  function renderUser() {
    var d = detail, u = d.user;
    var name = (u.first_name + ' ' + (u.last_name || '')).trim();
    $('d-title').textContent = name || u.email;
    var tags = $('d-tags'); tags.textContent = '';
    if (u.admin) tags.appendChild(el('span', { 'class': 'tag', text: 'admin' }));
    if (u.locked) tags.appendChild(el('span', { 'class': 'tag bad', text: 'locked: ' + (u.lock_reason || '') }));
    if (state && u.id) tags.appendChild(el('span', { 'class': 'muted', text: 'ID ' + u.id }));
    $('d-first').value = u.first_name; $('d-last').value = u.last_name || ''; $('d-email').value = u.email;
    $('d-meta').textContent = 'Created ' + date(u.created_at) + '.';

    var actions = $('d-actions'); actions.textContent = '';
    var path = '/api/users/' + u.id;
    actions.appendChild(button('Set password', 'quiet', function () {
      var password = prompt('New password for ' + u.email + ' (12 to 128 characters). This signs the user out everywhere.');
      if (password) run(call('POST', path + '/password', { password: password }), 'Password changed.');
    }));
    actions.appendChild(button('Sign out everywhere', 'quiet', function () { run(call('POST', path + '/sign-out'), 'User signed out.'); }));
    actions.appendChild(button(u.admin ? 'Remove admin' : 'Make admin', 'quiet', function () {
      if (u.admin || confirm('Give ' + u.email + ' full access to this panel?')) {
        run(call('POST', path + '/admin', { admin: !u.admin }), u.admin ? 'Admin rights removed.' : 'Admin rights granted.');
      }
    }));
    if (u.locked) actions.appendChild(button('Unlock', 'quiet', function () { run(call('POST', path + '/unlock'), 'User unlocked.'); }));
    else actions.appendChild(button('Lock', 'quiet', function () {
      var reason = prompt('Reason for the lock (optional). The user is signed out and cannot sign in.');
      if (reason !== null) run(call('POST', path + '/lock', { reason: reason }), 'User locked.');
    }));
    actions.appendChild(button('Delete account', 'danger', function () {
      var typed = prompt('This deletes the account, all its boards and all its files. It cannot be undone.\n\nType ' + u.email + ' to confirm.');
      if (typed !== null) run(call('DELETE', path, { email: typed }), 'User deleted.').then(function () { location.hash = '#/users'; });
    }));

    var ids = $('d-identities'); ids.textContent = '';
    if (!d.identities.length) ids.appendChild(el('p', { 'class': 'muted', text: 'No Google or Apple account is linked.' }));
    d.identities.forEach(function (identity) {
      ids.appendChild(el('div', { 'class': 'row' }, [
        el('strong', { text: identity.provider === 'google' ? 'Google' : 'Apple' }),
        el('span', { 'class': 'muted', text: 'linked ' + date(identity.created_at) }),
        button('Unlink', 'danger', function () {
          if (confirm('Unlink ' + identity.provider + ' from ' + u.email + '? An account that has no usable password can no longer sign in.')) {
            run(call('DELETE', path + '/identities/' + identity.provider), 'Sign-in method unlinked.');
          }
        })
      ]));
    });

    d.federatedIdentities.forEach(function (identity) {
      ids.appendChild(el('p', { text: identity.handle + ' (' + identity.issuer + ') · Last sign-in ' + date(identity.last_login_at) }));
    });
    if (d.federatedIdentities.length) ids.appendChild(button('Revoke federated sign-in', 'danger', function () {
      if (confirm('Remove all federated identities from this account and end its sessions?')) {
        run(call('DELETE', path + '/identities/federated'), 'Federated sign-in revoked.');
      }
    }));
    var sessions = $('d-sessions'); sessions.textContent = '';
    $('d-session-count').textContent = '(' + d.sessions.length + ')';
    $('d-sessions-empty').classList.toggle('hidden', d.sessions.length > 0);
    d.sessions.forEach(function (row) {
      sessions.appendChild(el('tr', {}, [cell(date(row.created_at)), cell(date(row.expires_at)), cell(el('code', { text: row.id.slice(0, 8) })),
        cell(button('End session', 'quiet', function () { run(call('DELETE', path + '/sessions/' + row.id), 'Session ended.'); }))]));
    });

    var st = d.storage;
    $('d-storage').textContent = st.files + ' files, ' + bytes(st.bytes) + ' of ' + bytes(st.limitBytes) + ' (' + Math.round(st.bytes / st.limitBytes * 100) + '%).';

    var boards = $('d-boards'); boards.textContent = '';
    $('d-board-count').textContent = '(' + d.boardCount + (d.boardCount > d.boards.length ? ', first ' + d.boards.length + ' shown' : '') + ')';
    d.boards.forEach(function (board) {
      var type = board.kind === 'home' ? 'Home' : board.trashed_at ? 'In trash' : 'Board';
      boards.appendChild(el('tr', {}, [cell(board.title || '-'), cell(type), cell(String(board.members)), cell(date(board.updated_at))]));
    });

    var shared = $('d-shared'); shared.textContent = '';
    $('d-shared-empty').classList.toggle('hidden', d.shared.length > 0);
    d.shared.forEach(function (row) { shared.appendChild(el('tr', {}, [cell(row.title || '-'), cell(row.owner_email), cell(row.role)])); });
  }

  function loadUser(id) {
    return call('GET', '/api/users/' + encodeURIComponent(id)).then(function (data) {
      detail = data;
      renderUser();
    }).catch(function (error) {
      if (error.message === 'User not found.') location.hash = '#/users';
      else if (error.message !== 'Sign in required.') toast(error.message);
    });
  }

  var auditRows = [];
  var auditDone = false;

  function loadReports() {
    return call('GET', '/api/reports').then(function (data) {
      var body = $('report-rows');
      body.textContent = '';
      $('reports-empty').classList.toggle('hidden', data.reports.length > 0);
      var labels = { spam: 'Spam', phishing: 'Phishing', other: 'Other' };
      data.reports.forEach(function (report) {
        var resolve = el('button', { 'class': 'quiet', type: 'button', text: 'Mark resolved',
          'aria-label': 'Mark ' + labels[report.reason] + ' report on ' + report.boardTitle + ' resolved' });
        resolve.addEventListener('click', function () {
          resolve.disabled = true;
          call('POST', '/api/reports/' + report.id + '/resolve').then(function () {
            $('reports-refresh').focus();
            return loadReports();
          }).catch(function (error) {
            resolve.disabled = false;
            toast(error.message);
          });
        });
        body.appendChild(el('tr', {}, [
          cell(report.boardTitle + ' (' + report.boardId + ')'), cell(labels[report.reason]), cell(date(report.createdAt)),
          cell(report.resolvedAt ? 'Resolved ' + date(report.resolvedAt) : resolve)
        ]));
      });
    }).catch(function (error) { toast(error.message); });
  }

  function renderAudit() {
    var body = $('audit');
    body.textContent = '';
    auditRows.forEach(function (row) {
      body.appendChild(el('tr', {}, [cell(date(row.at)), cell(row.actor), cell(row.action), cell(row.target || '-'), cell(row.detail || '-')]));
    });
    $('audit-empty').classList.toggle('hidden', auditRows.length > 0);
    $('audit-more').classList.toggle('hidden', auditDone || auditRows.length === 0);
  }

  function loadAudit(older) {
    var before = older && auditRows.length ? '?before=' + auditRows[auditRows.length - 1].id : '';
    return call('GET', '/api/audit' + before).then(function (data) {
      auditRows = older ? auditRows.concat(data.entries) : data.entries;
      auditDone = data.entries.length < 100;
      renderAudit();
    });
  }

  var SOURCE_LABELS = { env: 'Set by environment', admin: 'Set in this panel', none: 'Not set' };
  function renderGitHub(g) {
    var envOAuth = g.sources.oauth === 'env', envHook = g.sources.webhook === 'env';
    $('nav-github').textContent = g.oauthConfigured || g.hasWebhookSecret ? 'on' : '';
    $('g-key-source').textContent = g.sources.secret === 'env' ? 'MILABOARD_INTEGRATION_SECRET' : 'a key that was created on this server';
    $('g-callback').textContent = g.redirectUri || g.defaultRedirectUri;
    $('g-webhook-url').textContent = g.webhookUrl;
    $('g-oauth-source').textContent = SOURCE_LABELS[g.sources.oauth];
    $('g-webhook-source').textContent = SOURCE_LABELS[g.sources.webhook];
    $('g-oauth-env').classList.toggle('hidden', !envOAuth);
    $('g-webhook-env').classList.toggle('hidden', !envHook);
    $('g-client-id').value = g.clientId || '';
    $('g-client-secret').value = '';
    $('g-redirect').value = envOAuth ? g.redirectUri : g.redirectUri || '';
    $('g-redirect').placeholder = 'Callback URL override (default ' + g.defaultRedirectUri + ')';
    $('g-secret-saved').classList.toggle('hidden', !g.hasClientSecret);
    $('g-webhook-secret').value = '';
    $('g-webhook-saved').classList.toggle('hidden', !g.hasWebhookSecret);
    ['g-client-id', 'g-client-secret', 'g-redirect', 'g-save', 'g-clear'].forEach(function (id) { $(id).disabled = envOAuth; });
    ['g-webhook-secret', 'g-webhook-save', 'g-generate', 'g-webhook-clear'].forEach(function (id) { $(id).disabled = envHook; });
  }
  function loadGitHub() { return call('GET', '/api/integrations/github').then(renderGitHub); }
  function saveGitHub(body, done) {
    return call('PUT', '/api/integrations/github', body).then(function (g) { renderGitHub(g); toast(done); }).catch(function (error) { toast(error.message); });
  }
  function copyText(id) {
    var value = $(id).textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(value).then(function () { toast('Copied.'); }, function () { toast('Copy failed. Select the text instead.'); });
  }

  function lockForm(ids, locked) { ids.forEach(function (id) { $(id).disabled = locked; }); }
  function renderGoogle(g) {
    var env = g.source === 'env';
    $('go-source').textContent = SOURCE_LABELS[g.source];
    $('go-env').classList.toggle('hidden', !env);
    $('go-callback').textContent = g.redirectUri || g.defaultRedirectUri;
    $('go-client-id').value = g.clientId || '';
    $('go-client-secret').value = '';
    $('go-redirect').value = g.redirectUri || '';
    $('go-redirect').placeholder = 'Callback URL override (default ' + g.defaultRedirectUri + ')';
    $('go-secret-saved').classList.toggle('hidden', !g.hasClientSecret);
    lockForm(['go-client-id', 'go-client-secret', 'go-redirect', 'go-save', 'go-clear'], env);
  }
  function renderApple(a) {
    var env = a.source === 'env';
    $('ap-source').textContent = SOURCE_LABELS[a.source];
    $('ap-env').classList.toggle('hidden', !env);
    $('ap-callback').textContent = a.redirectUri || a.defaultRedirectUri;
    $('ap-client-id').value = a.clientId || '';
    $('ap-team-id').value = a.teamId || '';
    $('ap-key-id').value = a.keyId || '';
    $('ap-private-key').value = '';
    $('ap-redirect').value = a.redirectUri || '';
    $('ap-redirect').placeholder = 'Callback URL override (default ' + a.defaultRedirectUri + ')';
    $('ap-key-saved').classList.toggle('hidden', !a.hasPrivateKey);
    lockForm(['ap-client-id', 'ap-team-id', 'ap-key-id', 'ap-private-key', 'ap-redirect', 'ap-save', 'ap-clear'], env);
  }
  function renderSmtp(m) {
    var env = m.source === 'env';
    $('sm-source').textContent = SOURCE_LABELS[m.source];
    $('sm-env').classList.toggle('hidden', !env);
    $('sm-origin').classList.toggle('hidden', m.publicOriginConfigured);
    $('sm-host').value = m.host || '';
    $('sm-port').value = String(m.port || 465);
    $('sm-tls').value = m.tls || 'implicit';
    $('sm-from').value = m.from || '';
    $('sm-user').value = m.user || '';
    $('sm-password').value = '';
    $('sm-tls-ca').value = '';
    $('sm-password-saved').classList.toggle('hidden', !m.hasPassword);
    $('sm-ca-saved').classList.toggle('hidden', !m.hasTlsCa);
    lockForm(['sm-host', 'sm-port', 'sm-tls', 'sm-from', 'sm-user', 'sm-password', 'sm-tls-ca', 'sm-save', 'sm-clear'], env);
  }
  var federationFields = ['enabled', 'allowed_domains', 'blocked_domains'];
  function renderFederation(data) {
    federationFields.forEach(function (field) {
      var input = $('fed-' + field);
      input.disabled = data.locked.includes(field);
      if (field === 'enabled') input.checked = data.enabled;
      else input.value = data[field];
    });
    $('fed-save').disabled = data.locked.length === federationFields.length;
  }
  $('federation-form').onsubmit = function (event) {
    event.preventDefault();
    var body = {};
    federationFields.forEach(function (field) {
      var input = $('fed-' + field);
      if (!input.disabled) body[field] = field === 'enabled' ? input.checked : input.value;
    });
    saveIntegration('federation', body, 'Federation settings saved.');
  };
  var INTEGRATIONS = { federation: renderFederation, google: renderGoogle, apple: renderApple, smtp: renderSmtp };
  function loadIntegrations() {
    var fail = function (error) { toast(error.message); };
    loadGitHub().catch(fail);
    Object.keys(INTEGRATIONS).forEach(function (name) {
      call('GET', '/api/integrations/' + name).then(INTEGRATIONS[name]).catch(fail);
    });
  }
  function saveIntegration(name, body, done) {
    return call('PUT', '/api/integrations/' + name, body).then(function (data) { INTEGRATIONS[name](data); toast(done); }).catch(function (error) { toast(error.message); });
  }

  function refresh() {
    return call('GET', '/api/overview').then(function (data) {
      state = data;
      showApp();
      $('who').textContent = 'Signed in as ' + data.signedInAs;
      $('version').textContent = data.buildInfo.version || 'Unversioned';
      $('build-number').textContent = data.buildInfo.buildNumber || 'Unavailable';
      $('commit').textContent = data.buildInfo.commit || 'Unavailable';
      $('build-date').textContent = data.buildInfo.buildDate || 'Unavailable';
      renderModes(); renderCodes(); renderUsers();
      var r = route();
      if (r.pane === 'user') loadUser(r.userId);
      if (r.pane === 'integrations') loadIntegrations();
      if (r.pane === 'reports') loadReports();
      if (r.pane === 'backups') loadBackups(!backup);
      else if (!backup) call('GET', '/api/backups').then(function (d) { $('nav-backups').textContent = d.settings.enabled ? 'on' : 'off'; }).catch(function () {});
      return loadAudit(false);
    }).catch(function (error) { if (error.message !== 'Sign in required.') toast(error.message); });
  }

  $('login-form').addEventListener('submit', function (event) {
    event.preventDefault();
    call('POST', '/api/login', { email: $('login-email').value, password: $('login-password').value })
      .then(function () { $('login-password').value = ''; return refresh(); })
      .catch(function (error) { toast(error.message); });
  });
  $('d-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var r = route();
    run(call('PATCH', '/api/users/' + r.userId, { firstName: $('d-first').value, lastName: $('d-last').value, email: $('d-email').value }), 'Saved.');
  });
  $('b-frequency').addEventListener('change', syncBackupForm);
  $('b-remote').addEventListener('change', syncBackupForm);
  $('b-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var body = { settings: readBackupForm() };
    if ($('b-secret').value) body.secretAccessKey = $('b-secret').value;
    call('PUT', '/api/backups/settings', body).then(function () { toast('Backup settings saved.'); return loadBackups(true); })
      .catch(function (error) { toast(error.message); });
  });
  $('b-run').addEventListener('click', function () {
    call('POST', '/api/backups/run').then(function () { toast('Backup started.'); return loadBackups(false); }).catch(function (error) { toast(error.message); });
  });
  $('b-test').addEventListener('click', function () {
    var out = $('b-test-result'); out.textContent = 'Testing...';
    var body = { settings: { remote: readBackupForm().remote } };
    if ($('b-secret').value) body.secretAccessKey = $('b-secret').value;
    call('POST', '/api/backups/test', body).then(function (result) {
      out.textContent = result.ok ? 'Connection works. A test file was written and removed.' : 'Failed: ' + result.error;
    }).catch(function (error) { out.textContent = 'Failed: ' + error.message; });
  });
  $('b-forget').addEventListener('click', function () {
    if (!confirm('Forget the saved secret key? Cloud upload is turned off until you enter a key again.')) return;
    var settings = readBackupForm(); settings.remote.enabled = false;
    call('PUT', '/api/backups/settings', { settings: settings, clearSecret: true }).then(function () { toast('Saved key removed.'); return loadBackups(true); })
      .catch(function (error) { toast(error.message); });
  });
  $('g-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var body = { clientId: $('g-client-id').value, redirectUri: $('g-redirect').value };
    if ($('g-client-secret').value) body.clientSecret = $('g-client-secret').value;
    saveGitHub(body, 'GitHub OAuth settings saved.');
  });
  $('g-clear').addEventListener('click', function () {
    if (!confirm('Clear the GitHub OAuth settings? Users cannot connect with OAuth until you enter them again.')) return;
    saveGitHub({ clientId: '', redirectUri: '', clearClientSecret: true }, 'GitHub OAuth settings cleared.');
  });
  $('g-webhook-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!$('g-webhook-secret').value) { toast('Enter a webhook secret or select Generate.'); return; }
    $('g-generated').classList.add('hidden');
    saveGitHub({ webhookSecret: $('g-webhook-secret').value }, 'Webhook secret saved.');
  });
  $('g-generate').addEventListener('click', function () {
    if (!confirm('Generate a new webhook secret? Existing GitHub webhooks stop working until you enter the new secret in GitHub.')) return;
    call('POST', '/api/integrations/github/webhook-secret').then(function (data) {
      $('g-generated-value').textContent = data.webhookSecret;
      $('g-generated').classList.remove('hidden');
      return loadGitHub();
    }).catch(function (error) { toast(error.message); });
  });
  $('g-webhook-clear').addEventListener('click', function () {
    if (!confirm('Clear the webhook secret? GitHub webhooks stop working.')) return;
    $('g-generated').classList.add('hidden');
    saveGitHub({ clearWebhookSecret: true }, 'Webhook secret cleared.');
  });
  $('g-copy-callback').addEventListener('click', function () { copyText('g-callback'); });
  $('g-copy-webhook').addEventListener('click', function () { copyText('g-webhook-url'); });
  $('go-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var body = { clientId: $('go-client-id').value, redirectUri: $('go-redirect').value };
    if ($('go-client-secret').value) body.clientSecret = $('go-client-secret').value;
    saveIntegration('google', body, 'Google sign-in settings saved.');
  });
  $('go-clear').addEventListener('click', function () {
    if (!confirm('Clear the Google sign-in settings? Users cannot sign in with Google until you enter them again.')) return;
    saveIntegration('google', { clientId: '', redirectUri: '', clearClientSecret: true }, 'Google sign-in settings cleared.');
  });
  $('ap-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var body = { clientId: $('ap-client-id').value, teamId: $('ap-team-id').value, keyId: $('ap-key-id').value, redirectUri: $('ap-redirect').value };
    if ($('ap-private-key').value.trim()) body.privateKey = $('ap-private-key').value;
    saveIntegration('apple', body, 'Apple sign-in settings saved.');
  });
  $('ap-clear').addEventListener('click', function () {
    if (!confirm('Clear the Apple sign-in settings? Users cannot sign in with Apple until you enter them again.')) return;
    saveIntegration('apple', { clientId: '', teamId: '', keyId: '', redirectUri: '', clearPrivateKey: true }, 'Apple sign-in settings cleared.');
  });
  $('sm-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var body = { host: $('sm-host').value, port: Number($('sm-port').value || 465), tls: $('sm-tls').value, from: $('sm-from').value, user: $('sm-user').value };
    if ($('sm-password').value) body.password = $('sm-password').value;
    if ($('sm-tls-ca').value.trim()) body.tlsCa = $('sm-tls-ca').value;
    if (!body.user) body.clearPassword = true;
    saveIntegration('smtp', body, 'SMTP settings saved.');
  });
  $('sm-clear').addEventListener('click', function () {
    if (!confirm('Clear the SMTP settings? Password reset and invitation emails stop until you enter them again.')) return;
    saveIntegration('smtp', { host: '', port: 465, tls: 'implicit', from: '', user: '', clearPassword: true, clearTlsCa: true }, 'SMTP settings cleared.');
  });
  $('go-copy-callback').addEventListener('click', function () { copyText('go-callback'); });
  $('ap-copy-callback').addEventListener('click', function () { copyText('ap-callback'); });
  $('user-search').addEventListener('input', function () { if (state) renderUsers(); });
  window.addEventListener('hashchange', showTab);
  showTab();
  $('reports-refresh').addEventListener('click', loadReports);
  $('check-release').addEventListener('click', function () {
    var result = $('release-result');
    $('check-release').disabled = true;
    result.textContent = 'Checking GitHub…';
    call('POST', '/api/releases/check')
      .then(function (data) { result.textContent = data.message; })
      .catch(function (error) { result.textContent = error.message; })
      .finally(function () { $('check-release').disabled = false; });
  });
  $('audit-more').addEventListener('click', function () { loadAudit(true).catch(function (error) { toast(error.message); }); });
  $('logout').addEventListener('click', function () { call('POST', '/api/logout').then(showLogin); });

  $('code-form').addEventListener('submit', function (event) {
    event.preventDefault();
    run(call('POST', '/api/codes', { label: $('code-label').value, maxUses: $('code-uses').value, expiresInDays: $('code-days').value }), 'Code created.')
      .then(function (data) { if (data && data.code) { $('code-form').reset(); } });
  });

  $('user-form').addEventListener('submit', function (event) {
    event.preventDefault();
    run(call('POST', '/api/users', { firstName: $('u-first').value, lastName: $('u-last').value, email: $('u-email').value, password: $('u-pass').value }), 'User added.')
      .then(function (data) { if (data && data.ok) $('user-form').reset(); });
  });

  refresh().then(function () { if (!state) showLogin(); });
})();
</script>
</body>
</html>
`;
