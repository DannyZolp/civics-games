export const responseHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": [
    "authorization",
    "apikey",
    "content-type",
    "x-client-info",
    "x-region",
    "x-retry-count",
    "traceparent",
    "tracestate",
    "baggage",
  ].join(", "),
  "Cache-Control": "no-store",
};

export function preflightResponse() {
  return new Response(null, { status: 204, headers: responseHeaders });
}
