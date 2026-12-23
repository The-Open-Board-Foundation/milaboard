import type { BuildInfo } from '../shared/domain/build';

const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const version = Bun.env.MILABOARD_VERSION ?? '';
const build = Bun.env.MILABOARD_BUILD_NUMBER ?? '';
const commit = Bun.env.MILABOARD_COMMIT ?? '';
const date = Bun.env.MILABOARD_BUILD_DATE ?? '';

export const buildInfo: BuildInfo = Object.freeze({
  version: stableVersion.test(version) ? version : null,
  buildNumber: /^[1-9]\d*$/.test(build) && Number.isSafeInteger(Number(build)) ? Number(build) : null,
  commit: /^[a-f0-9]{40}$/i.test(commit) ? commit : null,
  buildDate: /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString() === date.replace('Z', '.000Z') ? date : null
});

export async function checkLatestRelease() {
  const unavailable = 'Could not check GitHub for releases. Try again later.';
  try {
    const response = await fetch('https://api.github.com/repos/The-Open-Board-Foundation/milaboard/releases/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Milaboard' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    });
    if (response.status === 404) return 'No public stable release was found.';
    if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
      return 'GitHub has limited requests. Try again later.';
    }
    if (!response.ok) return unavailable;
    const release = await response.json() as { tag_name?: string; draft?: boolean; prerelease?: boolean };
    const latest = release.tag_name?.replace(/^v/, '');
    if (release.draft || release.prerelease || !latest || !stableVersion.test(latest)) return unavailable;
    if (!buildInfo.version) return `Latest stable version: ${latest}. This build has no version to compare.`;
    const order = Bun.semver.order(latest, buildInfo.version);
    if (order > 0) return `A newer stable version is available: ${latest}.`;
    if (order === 0) return `The build version matches the latest stable version (${latest}).`;
    return `The build version is ahead of the latest stable version (${latest}).`;
  } catch {
    return unavailable;
  }
}
