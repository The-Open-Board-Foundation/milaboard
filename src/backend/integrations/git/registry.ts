import { githubProvider } from './github.provider';
import type { GitProviderId } from './types';

const providers = { github: githubProvider };

export const listGitProviders = () => Object.values(providers);
export const getGitProvider = (provider: GitProviderId) => providers[provider];

export function parseGitUrl(url: string) {
  for (const provider of listGitProviders()) {
    const ref = provider.parseUrl(url);
    if (ref) return ref;
  }
  return null;
}
