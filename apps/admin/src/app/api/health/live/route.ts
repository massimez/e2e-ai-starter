export const dynamic = "force-dynamic";

export function GET(): Response {
	return Response.json({
		service: "admin",
		status: "ok",
		timestamp: new Date().toISOString(),
	});
}
