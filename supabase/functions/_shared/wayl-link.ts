const WAYL_BASE_URL = "https://api.thewayl.com";

export async function getWaylLink(
  referenceId: string,
  token: string,
  fetcher: (request: Request) => Promise<Response> = fetch,
): Promise<Record<string, unknown>> {
  const request = new Request(
    `${WAYL_BASE_URL}/api/v1/links/${encodeURIComponent(referenceId)}`,
    {
      headers: { "X-WAYL-AUTHENTICATION": token },
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    },
  );
  const response = await fetcher(request);
  if (!response.ok) throw new Error(`Wayl link lookup failed (HTTP ${response.status}).`);

  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || Array.isArray(body) || !("data" in body)) {
    throw new Error("Invalid Wayl link response.");
  }
  const data = body.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid Wayl link response.");
  }
  return data as Record<string, unknown>;
}
