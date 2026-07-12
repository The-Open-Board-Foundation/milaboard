export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', ...headers }
});

export const jsonWithCookie = (body, cookie, status = 200) => json(body, status, { 'Set-Cookie': cookie });
