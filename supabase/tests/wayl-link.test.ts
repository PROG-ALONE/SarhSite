import { getWaylLink } from "../functions/_shared/wayl-link.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("Wayl lookup uses encoded reference and server header, without following redirects", async () => {
  const fake = async (request: Request) => {
    assert(request.url === "https://api.thewayl.com/api/v1/links/order%2F123", "wrong reference");
    assert(request.headers.get("X-WAYL-AUTHENTICATION") === "test-key", "wrong authentication");
    assert(request.redirect === "error" && request.signal instanceof AbortSignal, "unsafe request");
    return Response.json({ data: { referenceId: "order/123", total: "45000", currency: "IQD", status: "Complete" } });
  };
  const link = await getWaylLink("order/123", "test-key", fake);
  assert(link.referenceId === "order/123" && link.status === "Complete", "response not parsed");
});

Deno.test("Wayl lookup rejects HTTP, malformed response, and network failures", async () => {
  const replies: Array<() => Promise<Response>> = [
    async () => new Response("", { status: 401 }),
    async () => new Response("", { status: 403 }),
    async () => new Response("", { status: 404 }),
    async () => new Response("", { status: 500 }),
    async () => new Response("not-json"),
    async () => Response.json({ data: [] }),
    async () => Response.json({}),
    async () => { throw new Error("simulated network error"); },
    async () => { throw new DOMException("simulated timeout", "TimeoutError"); },
  ];
  for (const reply of replies) {
    let failed = false;
    try {
      await getWaylLink("local-reference", "test-key", reply);
    } catch {
      failed = true;
    }
    assert(failed, "lookup failure was treated as successful");
  }
});

Deno.test("Wayl lookup does not decide payment eligibility from provider status", async () => {
  for (const status of ["Pending", "Processing", "Rejected", "Cancelled", "Returned", "Complete"]) {
    const fake = async () => Response.json({ data: { status } });
    const result = await getWaylLink("local-reference", "test-key", fake);
    assert(result.status === status, "status was changed");
  }
});
