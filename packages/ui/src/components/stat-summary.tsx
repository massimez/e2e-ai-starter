import { Skeleton } from "@workspace/ui/components/skeleton";
import type { ReactNode } from "react";

export function StatSummary({ children }: { children: ReactNode }) {
	return (
		<div className="bg-card @container shrink-0 overflow-hidden rounded-xl border">
			<dl className="bg-border grid grid-cols-2 gap-px @3xl:grid-cols-12">
				{children}
			</dl>
		</div>
	);
}

export function StatCard({
	label,
	value,
	helper,
	isLoading = false,
	columns = 4,
	utilization,
}: {
	label: string;
	value: string | number;
	helper?: ReactNode;
	isLoading?: boolean;
	columns?: 3 | 4;
	utilization?: number;
}) {
	return (
		<div
			aria-busy={isLoading}
			className={`bg-card min-w-0 px-3 py-2.5 wrap-anywhere @3xl:px-4 ${columns === 3 ? "@max-3xl:nth-3:col-span-2 @3xl:col-span-4" : "@3xl:col-span-3"}`}
		>
			<dt className="text-muted-foreground flex items-center justify-between gap-2 text-xs font-medium">
				{label}
				{!isLoading && utilization !== undefined && (
					<span
						aria-hidden="true"
						className="bg-border h-2.5 w-14 shrink-0 [mask-image:repeating-linear-gradient(90deg,black_0_5px,transparent_5px_7px)] @max-sm:hidden"
					>
						<span
							className="bg-primary block h-full"
							style={{ width: `${Math.min(100, Math.max(0, utilization))}%` }}
						/>
					</span>
				)}
			</dt>
			<dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xl font-semibold tabular-nums">
				{isLoading ? (
					<Skeleton className="h-7 w-20 max-w-full" />
				) : (
					<>
						<bdi>{value}</bdi>
						{!!helper && (
							<span className="text-muted-foreground basis-full text-xs font-normal @xl:ms-auto @xl:basis-auto">
								{helper}
							</span>
						)}
					</>
				)}
			</dd>
		</div>
	);
}
