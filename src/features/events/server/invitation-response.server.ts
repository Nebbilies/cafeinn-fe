import 'server-only';

import { publicEnvironment } from '@/shared/config/env';

const contentType = 'application/x-www-form-urlencoded';
const tokenPattern = /^[a-f0-9]{64}$/;
const responseHeaders = {
  'Cache-Control': 'no-store',
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function renderInvitation(html: string, status: number) {
  const styled = html
    .replace('<head>', '<head><link rel="stylesheet" href="/invitation-response.css">')
    .replace('<main>', `<main data-error="${status >= 400}"><img class="brand" src="/brand/cafeinn-lockup-light.svg" width="142" height="52" alt="CafeInn">`);
  return new Response(styled, { status, headers: responseHeaders });
}

function localError(status: number, message: string) {
  return renderInvitation(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Artist invitation</title></head><body><main><h1>Artist invitation</h1><p>${message}</p></main></body></html>`, status);
}

function unavailable() {
  return localError(502, 'The invitation service is temporarily unavailable. Open the link in your email again to check your response.');
}

function readToken(params: URLSearchParams) {
  const tokens = params.getAll('token');
  return tokens.length === 1 && tokenPattern.test(tokens[0]) ? tokens[0] : null;
}

async function readForm(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;

  const decoder = new TextDecoder();
  let bytes = 0;
  let form = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new URLSearchParams(form + decoder.decode());
      bytes += value.byteLength;
      if (bytes > 1024) {
        await reader.cancel();
        return null;
      }
      form += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export async function handleInvitationResponse(
  request: Request,
  { invitationId, choice }: { invitationId: string; choice: string },
) {
  if (!/^[1-9]\d{0,9}$/.test(invitationId) || Number(invitationId) > 2_147_483_647 ||
      (choice !== 'accept' && choice !== 'decline')) {
    return localError(404, 'This invitation link is invalid.');
  }

  const submitting = request.method === 'POST';
  if (submitting && request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== contentType) {
    return localError(415, 'Submit your response from the invitation confirmation form.');
  }

  try {
    const params = submitting ? await readForm(request) : new URL(request.url).searchParams;
    const token = params && readToken(params);
    if (!token || (submitting && params?.size !== 1)) {
      return localError(400, 'The invitation link is incomplete or malformed.');
    }

    const upstream = process.env.API_UPSTREAM_ORIGIN || publicEnvironment.apiBaseUrl;
    const target = new URL(`/invitation-response/${invitationId}/${choice}`, upstream);
    if (!submitting) target.searchParams.set('token', token);

    const result = await fetch(target, {
      method: submitting ? 'POST' : 'GET',
      headers: submitting ? { 'Content-Type': contentType } : undefined,
      body: submitting ? new URLSearchParams({ token }) : undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
    if ((result.status >= 300 && result.status < 400) ||
        result.headers.get('content-type')?.split(';')[0] !== 'text/html') {
      await result.body?.cancel();
      return unavailable();
    }

    // The public backend endpoint renders escaped invitation terms and the authoritative response.
    // Its relative form action posts back here, so the browser stays on the frontend origin.
    const html = await result.text();
    return html.includes('<head>') && html.includes('<main>')
      ? renderInvitation(html, result.status)
      : unavailable();
  } catch {
    return unavailable();
  }
}
