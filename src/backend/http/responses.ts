const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store'
};

export const json = (body: any, status = 200, headers: Record<string, any> = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', ...securityHeaders, ...headers }
});

export const jsonWithCookie = (body: any, cookie: any, status = 200) => json(body, status, { 'Set-Cookie': cookie });
