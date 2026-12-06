import { Button } from "@workspace/ui/components/button";
import Link from "next/link";

export default function AdminNotFound() {
	return (
		<main className="bg-background mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
			<p className="text-muted-foreground font-mono text-xs tracking-widest uppercase">
				404
			</p>
			<h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
			<p className="text-muted-foreground text-sm">
				The requested platform backoffice page does not exist.
			</p>
			<Button asChild size="sm" variant="outline">
				<Link href="/">Back to Overview</Link>
			</Button>
		</main>
	);
}
