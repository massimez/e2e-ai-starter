import type { ReactNode } from "react";

export function ErrorState({
	action,
	message,
}: {
	action?: ReactNode;
	message: string;
}) {
	return (
		<div className="space-y-2">
			<p className="text-destructive text-sm" role="alert">
				{message}
			</p>
			{action}
		</div>
	);
}
