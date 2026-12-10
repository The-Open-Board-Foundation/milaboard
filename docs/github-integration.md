# GitHub integration

Milaboard creates link cards for GitHub repositories, issues, pull requests, branches, and commits. Public links work without a connection, subject to GitHub API rate limits. To load private links, connect a GitHub account in **Account settings > Integrations**.

## Server setup

| Variable | Value |
| --- | --- |
| `MILABOARD_INTEGRATION_SECRET` | Secret used to encrypt tokens. Use at least 16 characters. Generate a random value, for example with `openssl rand -hex 32`. Set this variable to enable personal access tokens and OAuth connections. |
| `MILABOARD_GITHUB_WEBHOOK_SECRET` | Optional shared secret for signed GitHub webhooks. Use at least 16 characters. |
| `MILABOARD_GITHUB_CLIENT_ID` | Client ID of a GitHub OAuth app. |
| `MILABOARD_GITHUB_CLIENT_SECRET` | Client secret of the OAuth app. |
| `MILABOARD_GITHUB_REDIRECT_URI` | Authorization callback URL, for example `https://boards.example.com/api/integrations/github/callback`. |

For OAuth, set the client ID, client secret, and redirect URI. Register the exact redirect URI as the authorization callback URL in the GitHub OAuth app. Use HTTPS in production and use the same origin as `MILABOARD_PUBLIC_ORIGIN`. HTTP is available on localhost during development. Restart Milaboard after you change these variables.

For Docker Compose, put the values in the deployment's `.env` file and add the variables you use under `services.app.environment` in a local Compose override. Recreate the service to apply the environment. Keep secrets outside version control.

## Repository access

OAuth requests the GitHub `repo` scope to load private repositories. This scope gives broad access. For narrower access, create a fine-grained personal access token. Select the repositories you need and grant read access to Issues and Pull requests. GitHub includes read access to repository metadata. Connect with the token in the Integrations tab.

Milaboard uses the connected account's access when loading or refreshing a GitHub card. The card stores a snapshot on the board. Anyone who can view the board can read the stored details, including on public boards. GitHub still checks access when a viewer opens the original link. Disconnecting removes the stored credential. Existing card snapshots stay on the board. Revoke the credential in GitHub if you also want to stop its use outside Milaboard.

## Storage

Milaboard stores encrypted credentials and board repository defaults in `integrations.sqlite`, next to the main database. Set `MILABOARD_INTEGRATIONS_DATABASE_PATH` to change this path. In the standard container setup, the default path is `/data/integrations.sqlite`.

Keep the encryption secret if you migrate the database. If you change or lose the secret, disconnect and reconnect the affected accounts. Back up the integration database separately when you need to preserve connections. Store the database backup and the secret securely.

## GitHub toolbar

Open **GitHub** in the board toolbar. In **Browse**, select a recent repository or enter `owner/repo`. Public repositories work without a GitHub connection. Connect GitHub in **Integrations** to browse private repositories and create issues.

Filter issues and pull requests by kind, state, or search text. Use **Add** to place a card on the board, **Add repo card** to add the repository itself, or **Import to column** to add up to 25 matching cards at once.

Use **New Issue** to create a GitHub issue and add its card to the board. On an editable issue card, use **Close** or **Reopen** to change the issue on GitHub. The connected GitHub account needs permission to write issues in that repository.

On an editable issue or pull request card, select **Show details**. Enter up to 2,048 characters and select **Comment**. The connected GitHub account needs permission to comment on that resource.

## Live sync and batch refresh

Set `MILABOARD_GITHUB_WEBHOOK_SECRET` and restart Milaboard. In each repository, open **Settings > Webhooks > Add webhook**. Set the payload URL to your Milaboard HTTPS address followed by `/api/webhooks/github`. Choose `application/json` and enter the same secret. Select **Issues** and **Pull requests** as individual events. Save the webhook and check the ping delivery.

Milaboard refreshes matching cards and attachments when GitHub sends an issue or pull request event. For private repositories, the board owner must connect a GitHub account that can read the resource. Check and review summaries retain their last values until the next manual refresh.

If GitHub cannot reach your server, open **GitHub** in the board toolbar and select **Refresh board cards**. Owners and editors can refresh up to 15 distinct URLs per request, including attachments and cards in columns. The refresh uses the current user's GitHub connection when available.

## Board default repository

In the GitHub toolbar, browse to a repository and select **Set board default**. The GitHub toolbar and card attachment picker start with this repository the next time they open. Use **Clear default** to remove it. Board owners and editors can change the default.

## Card attachments

Select a Note, To-do, or Document card, then open **GitHub** in the sidebar. On the **Attach** tab, choose **PRs & Issues**, **Branches**, **Commits**, or **Paste URL**. Enter a repository as `owner/repo` to browse it, or paste a GitHub URL. Select **Attach** beside the resource. Each card can store up to 10 attachments.

Open **Attached** to see all resources for the card. Use **Open** to visit GitHub. Editors can use **Refresh** to get current details and **Remove** to detach a resource. Use **Close** or **Reopen** to change an attached issue. Use **Copy branch name** to copy a name based on the card title. The name includes the first attached issue number when available, for example `issue-42-fix-login-timeout`. The first three attachments also appear on the card. For a Document, these badges appear in detail view.

Pull request previews show the source and target branches, check status, and review status when GitHub returns them. These details reflect the most recent refresh. Check and review summaries use up to 20 results per request.

To create an issue, open **Create Issue from Card**. Milaboard fills the title and description from the card. Review the text and repository, then select **Create & attach**. The connected GitHub account must have permission to create issues in that repository.
