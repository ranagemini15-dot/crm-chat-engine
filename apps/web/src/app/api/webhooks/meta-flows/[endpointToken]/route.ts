export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function getInternalApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001/api/v1'
  ).replace(/\/$/, '');
}

/**
 * Server-only proxy for Meta WhatsApp Flows Data Exchange.
 * Forwards raw request bytes & X-Hub-Signature-256 untouched to the backend API
 * inside the Docker network so RSA private keys and App Secrets never touch the browser.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ endpointToken: string }> },
): Promise<Response> {
  const { endpointToken } = await context.params;
  if (!endpointToken || endpointToken.length < 16) {
    return new Response('Endpoint not found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  const rawBody = await request.arrayBuffer();
  const signature = request.headers.get('x-hub-signature-256');
  const contentType = request.headers.get('content-type') || 'application/json';

  const forwardHeaders = new Headers();
  forwardHeaders.set('Content-Type', contentType);
  if (signature) {
    forwardHeaders.set('X-Hub-Signature-256', signature);
  }

  try {
    const upstream = await fetch(
      `${getInternalApiBaseUrl()}/webhooks/meta-flows/${encodeURIComponent(endpointToken)}`,
      {
        method: 'POST',
        headers: forwardHeaders,
        body: rawBody,
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      },
    );

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'text/plain',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response('Upstream timeout', {
      status: 504,
      headers: { 'Content-Type': 'text/plain' },
    });
  }
}
