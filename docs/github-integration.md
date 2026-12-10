# GitHub integration

Milaboard creates link cards for GitHub repositories, issues, pull requests, branches, and commits. Public links work without a connection, subject to GitHub API rate limits. To load private links, connect a GitHub account in **Account settings > Integrations**.

## Server setup

Personal access tokens work without setup. On first use, Milaboard creates a random encryption key and keeps it in `admin.sqlite`. To use your own key, set `MILABOARD_INTEGRATION_SECRET`.

Configure GitHub OAuth and webhooks in the **Admin Panel**, on the **Integrations** page. Changes apply at once, without a restart. The page shows:

- The **OAuth Callback URL**. Register this URL as the authorization callback URL in the GitHub OAuth app.
- The **Webhook URL**, for use in the repository webhook settings.
- Fields for the client ID, client secret, and an optional callback URL override. The client secret is encrypted and is never shown again after you save it. Leave the field empty to keep the saved secret.
- A webhook secret field. Select **Generate** to create a random secret. The panel shows the generated secret one time, so copy it into GitHub immediately.

The default callback URL uses `MILABOARD_PUBLIC_ORIGIN`. Without it, the callback URL uses `http://localhost` and the frontend port. Use HTTPS in production.

Environment variables are still supported and take precedence. When a value comes from the environment, the panel shows "Set by environment" and you cannot edit it there.

| Variable | Value |
| --- | --- |
| `MILABOARD_INTEGRATION_SECRET` | Optional secret used to encrypt tokens and saved panel secrets. Use at least 16 characters, for example from `openssl rand -hex 32`. |
| `MILABOARD_GITHUB_WEBHOOK_SECRET` | Optional shared secret for signed GitHub webhooks. Use at least 16 characters. |
| `MILABOARD_GITHUB_CLIENT_ID` | Client ID of a GitHub OAuth app. |
| `MILABOARD_GITHUB_CLIENT_SECRET` | Client secret of the OAuth app. |
| `MILABOARD_GITHUB_REDIRECT_URI` | Authorization callback URL, for example `https://boards.example.com/api/integrations/github/callback`. |

Set the three OAuth variables together. The redirect URI must use the same origin as `MILABOARD_PUBLIC_ORIGIN` in production. Restart Milaboard after you change environment variables.

## Repository access

OAuth requests the GitHub `repo` scope to load private repositories. This scope gives broad access. For narrower access, create a fine-grained personal access token. Select the repositories you need and grant read access to Issues and Pull requests. GitHub includes read access to repository metadata. Connect with the token in the Integrations tab.

Milaboard uses the connected account's access when loading or refreshing a GitHub card. The card stores a snapshot on the board. Anyone who can view the board can read the stored details, including on public boards. GitHub still checks access when a viewer opens the original link. Disconnecting removes the stored credential. Existing card snapshots stay on the board. Revoke the credential in GitHub if you also want to stop its use outside Milaboard.

## Storage

Milaboard stores encrypted credentials and board repository defaults in `integrations.sqlite`, next to the main database. Set `MILABOARD_INTEGRATIONS_DATABASE_PATH` to change this path. In the standard container setup, the default path is `/data/integrations.sqlite`.

The encryption key is in `admin.sqlite`, or in `MILABOARD_INTEGRATION_SECRET` when you set it. Keep the key if you migrate the database. If you change or lose the key, enter the OAuth client secret and webhook secret again in the Admin Panel, and disconnect and reconnect the affected accounts. Back up the integration database and `admin.sqlite` when you need to preserve connections. Store the backups and the key securely.

## GitHub toolbar

Open **GitHub** in the board toolbar. In **Browse**, select a recent repository or enter `owner/repo`. Public repositories work without a GitHub connection. Connect GitHub in **Integrations** to browse private repositories and create issues.

Filter issues and pull requests by kind, state, or search text. Use **Add** to place a card on the board, **Add repo card** to add the repository itself, or **Import to column** to add up to 25 matching cards at once.

Use **New Issue** to create a GitHub issue and add its card to the board. On an editable issue card, use **Close** or **Reopen** to change the issue on GitHub. The connected GitHub account needs permission to write issues in that repository.

On an editable issue or pull request card, select **Show details**. Enter up to 2,048 characters and select **Comment**. The connected GitHub account needs permission to comment on that resource.

## Live sync and batch refresh

Set a webhook secret in the Admin Panel, or set `MILABOARD_GITHUB_WEBHOOK_SECRET` and restart Milaboard. In each repository, open **Settings > Webhooks > Add webhook**. Set the payload URL to the Webhook URL from the Admin Panel, which is your Milaboard HTTPS address followed by `/api/webhooks/github`. Choose `application/json` and enter the same secret. Select **Issues** and **Pull requests** as individual events. Save the webhook and check the ping delivery.

Milaboard refreshes matching cards and attachments when GitHub sends an issue or pull request event. For private repositories, the board owner must connect a GitHub account that can read the resource. Check and review summaries retain their last values until the next manual refresh.

If GitHub cannot reach your server, open **GitHub** in the board toolbar and select **Refresh board cards**. Owners and editors can refresh up to 15 distinct URLs per request, including attachments and cards in columns. The refresh uses the current user's GitHub connection when available.

## Board default repository

In the GitHub toolbar, browse to a repository and select **Set board default**. The GitHub toolbar and card attachment picker start with this repository the next time they open. Use **Clear default** to remove it. Board owners and editors can change the default.

## Card attachments

Select a Note, To-do, or Document card, then open **GitHub** in the sidebar. On the **Attach** tab, choose **PRs & Issues**, **Branches**, **Commits**, or **Paste URL**. Enter a repository as `owner/repo` to browse it, or paste a GitHub URL. Select **Attach** beside the resource. Each card can store up to 10 attachments.

Open **Attached** to see all resources for the card. Use **Open** to visit GitHub. Editors can use **Refresh** to get current details and **Remove** to detach a resource. Use **Close** or **Reopen** to change an attached issue. Use **Copy branch name** to copy a name based on the card title. The name includes the first attached issue number when available, for example `issue-42-fix-login-timeout`. The first three attachments also appear on the card. For a Document, these badges appear in detail view.

Pull request previews show the source and target branches, check status, and review status when GitHub returns them. These details reflect the most recent refresh. Check and review summaries use up to 20 results per request.

To create an issue, open **Create Issue from Card**. Milaboard fills the title and description from the card. Review the text and repository, then select **Create & attach**. The connected GitHub account must have permission to create issues in that repository.
