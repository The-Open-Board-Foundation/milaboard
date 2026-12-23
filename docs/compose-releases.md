# Pull releases by digest

The release workflow publishes images to
`ghcr.io/the-open-board-foundation/milaboard`. A successful push to main
updates `:staging` after CI and the container health check pass. Manual approval
updates `:latest` to the same digest for production. The workflow has no
connection to the host. A successful job confirms publication only.

## Release versions

The first production version is `0.1.0`. Each build checks all commit messages
since the highest stable Git tag of the form `vX.Y.Z`. That tag must be an
ancestor of the main commit. The largest applicable change wins.

- A header such as `feat!:` or `fix(api)!:`, or a line that starts with
  `BREAKING CHANGE: ` or `BREAKING-CHANGE: `, increases the major version.
- A header such as `feat:` or `feat(ui):` increases the minor version.
- All other changes increase the patch version. This includes fixes,
  maintenance and messages without a conventional prefix.

Use a space after the colon. For squash merges, use the prefix in the final
commit title. Unapproved builds do not reserve a version.

For example, run 42 publishes `:0.1.0-rc.42` and `:staging` after the health
check. The container reports `MILABOARD_VERSION=0.1.0` and
`MILABOARD_BUILD_NUMBER=42` on both channels. `MILABOARD_COMMIT` contains
the full commit SHA. `MILABOARD_BUILD_DATE` contains the UTC build time
in ISO 8601 format. Approval reserves Git tag `v0.1.0`, publishes `:0.1.0`
and `:latest`, then creates a GitHub release with generated release notes.

## Configure publication

Before you push to main, configure the GitHub `production` environment.
Add at least one required reviewer and disable bypass of protection rules.
Restrict both `staging` and `production` to main. Allow staging without review.
The workflow stops before publication to `:latest` if it cannot verify a
production approval in the run history. Limit package
write access to this workflow. The host trusts these registry tags.
Allow the workflow token to write packages and cancel runs. Allow the
production job to create Git tags and releases with `contents: write`.
Protect stable Git tags from updates and deletion. Keep other publishers
from writing version tags because registry checks and writes are separate.
Remove obsolete remote deployment keys, host credentials and deployment
runner settings when you switch to local updates.

## Prepare the host

Use a trusted Linux account with Bash, Python 3, GNU utilities, local Docker,
Buildx and Compose. Compose must support `!reset`, optional environment files
and `up --wait`. Use the same CPU architecture as the published image.
For a private package, sign in to GHCR with read access as this account.
The helper uses the account's home directory and default Docker context.
Docker access can give full host control. Never mount the Docker socket in
the app. Keep the checkout and scheduler under trusted control.

Two installations can share one Docker daemon. Use separate checkouts with
different directory names. Compose uses each directory name as its project
name. For example, use these settings in each checkout's private `.env`.

| Directory | Channel | `MILABOARD_HTTP_PORT` | `MILABOARD_ADMIN_HTTP_PORT` |
| --- | --- | --- | --- |
| `/srv/milaboard-staging` | staging | 6454 | 6455 |
| `/srv/milaboard-production` | production | 6452 | 6453 |

Use a different `MILABOARD_PUBLIC_ORIGIN`, proxy route, passwords, integration
secret and external credentials for each project. Keep staging private.
Keep both admin ports local. Give each project its own `data`, `backups`,
maintenance lock and image pin. Do not share files through links or mounts.
Use separate hosts if the operators need different levels of Docker access.

Follow the [container guide](container-deployment.md) for network settings
and permissions. Use the supplied `compose.yaml` and default storage paths.
Keep Docker and Compose control variables out of `.env`. Do not use the
development environment file, custom overrides or project flags.

## Start each project

From the checkout, set the channel once. Use `production` in the production
directory. The command refuses to overwrite an existing channel file.

```bash
(set -C; printf '%s\n' staging > .milaboard-channel)
```

For a running installation, make a verified backup and skip initialization.
Review the selected tag before the first update. An existing local build
will be replaced on that update. Keep any generated pin.

For a **new, empty** project, first wait for the corresponding tag to exist.
Use Bash as the account that owns the data and backup folders (UID 1000).
Create `.env` first. The following commands refuse to overwrite a pin or
reuse an existing data folder.

```bash
(
  set -euC
  umask 077
  case "$(cat .milaboard-channel)" in
    staging) tag=staging ;;
    production) tag=latest ;;
    *) exit 2 ;;
  esac
  repository=ghcr.io/the-open-board-foundation/milaboard
  digest=$(docker buildx imagetools inspect "$repository:$tag" --format '{{.Manifest.Digest}}')
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ && -f .env ]]
  image="$repository@$digest"
  docker pull "$image"
  mkdir data backups
  mkdir data/files
  printf '# Managed by scripts/container-deploy.sh\nservices:\n  app:\n    build: !reset null\n    image: %s\n' "$image" > compose.override.yaml
  docker compose up -d --no-build --pull never --wait app
)
```

Check the origin and admin account. Run `scripts/container-deploy.sh` once.
It needs one running app with a database and upload folder. It checks the
project directory, Compose files, mounts and storage paths. If the healthy
app and pin already match the registry digest, it exits without downtime.

## Schedule local updates

For example, add these entries to the trusted account's crontab. Configure
the scheduler to retain output and report errors.

```cron
*/5 * * * * /srv/milaboard-staging/scripts/container-deploy.sh
2-59/5 * * * * /srv/milaboard-production/scripts/container-deploy.sh
```

The helper holds the project maintenance lock. It resolves the tag and pulls
by digest before downtime. It stops the app, verifies a backup, writes the
pin, plans and applies migrations, then checks API health, Docker health and
the running image. Keep `compose.override.yaml` for standard Compose commands.
A Docker restart uses the existing image. Update the host scripts separately.
Disable the schedule during manual maintenance.

## Pending production reviews

Each push to main starts a cleanup job in parallel with CI. It uses
`actions: write` to cancel older runs of this workflow for other commits
that still await production review. A second check runs after staging
finishes or is skipped, including when CI fails. Neither check blocks approval.

The checks skip active tag updates. GitHub handles review and cancellation
as separate requests. If you approve during cancellation, the old run can
still be canceled. The approval and tag jobs also check the main commit.
Cancel obsolete reviews manually if they appear after both checks or if
the API fails.

## Approve production

1. Open the **Release Milaboard** run for the current main commit. Wait for
   the staging LXC to poll and install the digest in the `staging` job summary.
   Run these commands in the staging project directory.

   ```sh
   docker compose ps app
   docker inspect -f '{{.Config.Image}} {{.State.Health.Status}}' "$(docker compose ps -q app)"
   ```

2. Confirm the app is healthy. Compare the full `sha256:…` value after `@`
   with the staging job summary. Verify the staging site and its data.
3. In the same run, select **Review deployments**. Select `production`
   and **Approve and deploy** only for the commit and digest you checked.
   While approval is pending, new pushes can still update staging.
4. Check the `production` job summary. After approval, the workflow checks
   main, the image revision and the staging digest before it updates
   `:latest` without a rebuild. If main or staging changed, check the new
   run instead. A repeat attempt can reuse the review history. To prevent
   reuse of an approval, the approval job accepts only the first attempt.
   Push a new commit to start a fresh release if necessary.
5. Approval does not update the host. Wait for the production LXC to poll.
   For manual updates, run `scripts/container-deploy.sh` separately in the
   production project directory. Repeat the health and digest checks there.
   Confirm that the running digest matches the approved value.

## Interrupted publication

Main can advance between the final commit check and a GHCR tag update.
Compare the current main SHA with the run commit. Check the registry digest
with `docker buildx imagetools inspect` for `:staging` or `:latest`. Compare it
with the job summary and the digest on the host. If an older run updated a
channel, wait for the current main run to update staging. Verify that build
and approve it for production when ready. Keep the version tags unchanged.

GitHub and the registry cannot update all tags in one transaction. If a
job fails after it reserves a Git tag, compare that tag, the release and
the registry digests with the approved run. Do not move or reuse a reserved
version. A new push starts a fresh review and uses the next version.
Check the production host even if only release note publication failed.
The host can already have pulled the new `:latest` digest.

## Hosts that manage the app lifecycle

Use one controller per app. If the host manages containers, disable the
Compose scheduler. Configure the controller to poll the same tag and pin
the resolved digest. Give each app separate persistent storage at `/data`
and `/backups`, its own secrets and origin, and a private admin port.
Run one app replica. Disable rolling replacement and automatic rollback.

Before replacement, block other maintenance, stop all writers and verify a
backup of the full data directory. With the new image and the same mounts
and settings, run `bun scripts/upgrade-db.ts /data/milaboard.sqlite`, then
`bun scripts/upgrade-db.ts --apply /data/milaboard.sqlite`. Start that digest
only after both commands succeed. Check the image digest, container health
and `/api/health` with the configured host. If the controller cannot run this
sequence, keep updates manual. Stop on failure and use the recovery steps below.

## Recovery

Disable polling. Check scheduler output, `docker compose ps -a`,
`docker compose logs app` and the pin. After a failure during maintenance,
the helper attempts to stop the app and keeps the lock. Check for active
maintenance or migration containers. Confirm the app is stopped. Preserve
the lock, data, archives and any candidate file during diagnosis.

Check SQLite `PRAGMA user_version` against the image schema. Never start an
older image on a changed database. Recover with a compatible image or restore
the verified pre-upgrade archive with its matching image. For a restore,
keep the failed installation stopped and locked. Use a separate, empty
Compose project with the matching digest and no existing data. Follow the
[restore procedure](container-deployment.md#restore-with-the-script) there. This prevents
the restore script from restarting the old image on migrated data if it fails.
Verify health and user data before routing traffic or enabling deployments.

For recovery in place, confirm the schema and image are compatible before
recreating the app. Keep automation disabled. After recovery, check that no
maintenance process is active. Move any candidate file out of the lock and
follow the [lock removal procedure](container-deployment.md#maintenance-lock).
