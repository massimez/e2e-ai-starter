import { Loader2 } from "lucide-react";

export function ContentLoader({ label }: { label: string }) {
	return (
		<div
			className="text-muted-foreground flex items-center gap-2 text-sm"
			role="status"
		>
			<Loader2
				aria-hidden="true"
				className="size-4 shrink-0 motion-safe:animate-spin"
			/>
			<span>{label}</span>
		</div>
	);
}
