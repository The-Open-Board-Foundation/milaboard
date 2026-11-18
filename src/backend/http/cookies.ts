export const parseCookies = (cookieHeader) => {
  const cookies = {};
  for (const part of cookieHeader?.split(';') || []) {
    const [key, ...rest] = part.trim().split('=');
    if (key) cookies[key] = rest.join('=').trim();
  }
  return cookies;
};
