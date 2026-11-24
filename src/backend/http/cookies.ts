export const parseCookies = (cookieHeader: any) => {
  const cookies: Record<string, any> = Object.create(null);
  for (const part of cookieHeader?.split(';') || []) {
    const [key, ...rest] = part.trim().split('=');
    if (key) cookies[key] = rest.join('=').trim();
  }
  return cookies;
};
