# Deploy a release by digest

This option is for the standard Linux Compose installation. Local builds still
use the [container guide](container-deployment.md). A push to main runs CI,
checks a candidate container and publishes a unique candidate tag. With
`MILABOARD_DEPLOY_ENABLED` unset or false, the workflow leaves both `staging`
and `latest` unchanged. The tag `latest` can be old or absent.

## Prepare each host

Use a separate host or VM for each environment. Use separate SSH keys, Docker
daemons, data, backups, origins and secrets. Keep the staging service private.
Use a trusted checkout with the supplied scripts and unmodified `compose.yaml`.
Install Bash, Python 3, GNU utilities, Docker and Compose with support for
`!reset`, optional environment files and `up --wait`. Use the candidate's CPU
architecture. Give the deployment account access to Docker and the checkout.
Docker access can give full host control. Use UID 1000 for access to private
data and backups. If GHCR is private, sign in on each host with read access.

Follow the container guide for `.env`, network settings and folder permissions.
Use the container settings in that guide. The development `.env.example`
sets different storage paths. Leave `MILABOARD_DATABASE_PATH`,
`MILABOARD_FILE_STORAGE_PATH` and `MILABOARD_BACKUP_DIR` unset to use
`/data/milaboard.sqlite`, `/data/files` and `/backups`, respectively.
Keep Docker and Compose control variables out of `.env`. Use the default local
Docker socket. Use a unique project directory name. Do not use custom Compose
files, external project flags or other deployment tools for this installation.

For an existing running installation, make a separate verified backup first.
Skip the following initialization commands. For a **new, empty** installation,
set `DIGEST` to a reviewed candidate digest from the publication job. Run
these commands in Bash from the checkout. They create a private Compose
override and refuse to replace an existing file.

```bash
(
  set -euC
  umask 077
  [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]]
  image="ghcr.io/the-open-board-foundation/milaboard@$DIGEST"
  mkdir -p data/files backups
  docker pull "$image"
  printf '# Managed by scripts/container-deploy.sh\nservices:\n  app:\n    build: !reset null\n    image: %s\n' "$image" > compose.override.yaml
  docker compose up -d --no-build --pull never --wait app
)
```

Check the public origin and the admin account. Confirm that `docker compose ps`
shows one healthy app. The deployment command requires a running instance
with the local database and upload folder. It does not initialize empty data.

Add one line to the deployment account's `authorized_keys`. Replace the path
and public key. Keep the checkout and SSH configuration under trusted control.
Disable password login and client environment imports for this account.

```text
restrict,command="/srv/milaboard/scripts/container-deploy.sh" ssh-ed25519 PUBLIC_KEY
```

The key permits only `deploy sha256:<64 lowercase hex digits>` for the fixed
Milaboard GHCR repository. A key holder can select any digest in that repository.
Protect the key like an administrator credential.

## Activate the workflow

1. Create GitHub environments named `staging` and `production`. Restrict both
   to main. Require production reviewers where available.
2. In each environment set secrets `DEPLOY_HOST`, `DEPLOY_USER`,
   `DEPLOY_SSH_KEY` (private key) and `DEPLOY_KNOWN_HOSTS` (independently
   verified host key). Set variable `DEPLOY_PORT` if SSH uses a port other
   than 22. Use the matching `[host]:port` entry for that port.
3. The deployment job uses `ubuntu-latest` by default. For private hosts, set
   repository variable `MILABOARD_DEPLOY_RUNNER` to a trusted runner label.
   The runner needs Docker, Bash, GitHub CLI, SSH, GHCR and access to both
   targets. Keep untrusted jobs off that runner. Configure the runner service
   to start at boot and check its status after a restart.
4. Set repository variable `MILABOARD_DEPLOY_ENABLED` to `true`. The next
   successful main push deploys to staging. Check the staging site and copy
   the digest from the job summary.
5. Run **Release Milaboard** manually on main with that exact digest. Approve
   the production job. The workflow checks the staging tag and current main
   revision. Only a healthy production deployment advances `latest`.

## Operation and recovery

The host checks the pull before downtime. It holds the maintenance lock,
stops the app, verifies a backup, pins the image, plans and applies migrations,
then checks the API, Docker health and running image. Keep the generated
`compose.override.yaml`. Standard Compose commands use that pin. The app
uses `unless-stopped` across Docker restarts. A restart does not fetch a release.
Update host scripts separately when the maintenance procedure changes.

On failure, disable deployment and check the workflow log, `docker compose ps -a`,
`docker compose logs app` and the pin. A lost SSH connection or tag failure
can leave a successful deployment in place. If the lock remains, check for
active maintenance or migration containers. Confirm the app is stopped.
Preserve the lock, data, archives and any candidate file during diagnosis.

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
