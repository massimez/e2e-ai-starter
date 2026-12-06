"use client";

import type {
	AiThreadsResponse,
	WorkspaceBriefResponse,
} from "@workspace/ai-core/contracts";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import { DeleteConfirmationDialog } from "@workspace/ui/components/delete-confirmation-dialog";
import {
	client,
	orgHeadersInit,
	parseApiResponse,
} from "@workspace/web-core/api-client";
import {
	ChevronLeft,
	ChevronRight,
	Loader2,
	Sparkles,
	Trash2,
} from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import {
	type AiChargeStatus,
	attemptWorkspaceBrief,
	type BriefRequest,
	type BriefRequestOutcome,
} from "@/lib/ai-request-recovery";
import type { WorkspaceWallet } from "@/lib/organization-hooks";
import { renderSafeMarkdown } from "./markdown-renderer";

function formatLocalizedUtcDate(
	value: string | Date,
	formatter: Intl.DateTimeFormat,
	fallback: string
): string {
	const parsed = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(parsed.getTime())) {
		return fallback;
	}
	return formatter.format(parsed);
}

interface ThreadHistorySidebarProps {
	activeThreadId: string | null;
	canDeleteThreads: boolean;
	deleteError: string | null;
	deletingThreadId: string | null;
	hasMore: boolean;
	isError: boolean;
	isPending: boolean;
	onDeleteThread: (threadId: string) => void;
	onPageChange: (nextPage: number) => void;
	onSelectThread: (threadId: string) => void;
	page: number;
	threads: AiThreadsResponse["threads"];
}

export function ThreadHistorySidebar({
	activeThreadId,
	canDeleteThreads,
	deleteError,
	deletingThreadId,
	hasMore,
	isError,
	isPending,
	onDeleteThread,
	onPageChange,
	onSelectThread,
	page,
	threads,
}: ThreadHistorySidebarProps) {
	const t = useTranslations("Ai.threads");
	const tCommon = useTranslations("Ai.common");
	const locale = useLocale();
	const dateFormatter = useMemo(
		() =>
			new Intl.DateTimeFormat(locale, {
				dateStyle: "medium",
				timeZone: "UTC",
			}),
		[locale]
	);
	const numberFormatter = useMemo(
		() => new Intl.NumberFormat(locale),
		[locale]
	);
	const [threadToDelete, setThreadToDelete] = useState<{
		id: string;
		title: string;
	} | null>(null);

	let body = (
		<ul className="max-h-72 space-y-1 overflow-y-auto overscroll-contain">
			{threads.map((thread) => {
				const isSelected = activeThreadId === thread.id;
				const title = thread.title?.trim() || t("untitled");
				const isDeleting = deletingThreadId === thread.id;
				return (
					<li className="group flex items-center gap-1" key={thread.id}>
						<button
							aria-current={isSelected ? "true" : undefined}
							className={`focus-visible:ring-ring min-w-0 flex-1 rounded-lg px-3 py-2 text-start text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none ${
								isSelected
									? "bg-primary/10 text-primary font-medium"
									: "text-foreground hover:bg-muted/60"
							}`}
							onClick={() => onSelectThread(thread.id)}
							type="button"
						>
							<div className="truncate">{title}</div>
							<div className="text-muted-foreground mt-0.5 text-[10px]">
								{formatLocalizedUtcDate(
									thread.updatedAt,
									dateFormatter,
									tCommon("unknownDate")
								)}
							</div>
						</button>
						<Button
							aria-label={t("deleteAriaLabel", { title })}
							className="text-muted-foreground hover:text-destructive size-8 shrink-0"
							disabled={!canDeleteThreads || isDeleting}
							onClick={() => setThreadToDelete({ id: thread.id, title })}
							size="icon"
							type="button"
							variant="ghost"
						>
							{isDeleting ? (
								<Loader2
									aria-hidden="true"
									className="h-3.5 w-3.5 animate-spin"
								/>
							) : (
								<Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
							)}
						</Button>
					</li>
				);
			})}
		</ul>
	);

	if (isPending) {
		body = (
			<div className="text-muted-foreground flex items-center gap-2 px-2 py-4 text-xs">
				<Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
				<span>{t("loading")}</span>
			</div>
		);
	} else if (isError) {
		body = (
			<p className="text-muted-foreground px-2 py-4 text-xs">
				{t("loadError")}
			</p>
		);
	} else if (threads.length === 0) {
		body = (
			<p className="text-muted-foreground px-2 py-4 text-xs leading-relaxed">
				{t("empty")}
			</p>
		);
	}

	return (
		<aside aria-label={t("asideLabel")}>
			<Card className="border-border/60 bg-card/70 gap-0 py-0 shadow-xs backdrop-blur-xs">
				<CardHeader className="border-border/60 flex flex-row items-center justify-between border-b px-4 py-3.5">
					<CardTitle className="text-sm font-semibold">{t("title")}</CardTitle>
					{page > 0 || hasMore ? (
						<div className="flex items-center gap-1">
							<Button
								aria-label={t("previousPage")}
								className="size-6"
								disabled={page <= 0 || isPending}
								onClick={() => onPageChange(Math.max(0, page - 1))}
								size="icon"
								type="button"
								variant="ghost"
							>
								<ChevronLeft
									aria-hidden="true"
									className="h-3.5 w-3.5 rtl:rotate-180"
								/>
							</Button>
							<span className="text-muted-foreground text-[10px]">
								{numberFormatter.format(page + 1)}
							</span>
							<Button
								aria-label={t("nextPage")}
								className="size-6"
								disabled={!hasMore || isPending}
								onClick={() => onPageChange(page + 1)}
								size="icon"
								type="button"
								variant="ghost"
							>
								<ChevronRight
									aria-hidden="true"
									className="h-3.5 w-3.5 rtl:rotate-180"
								/>
							</Button>
						</div>
					) : null}
				</CardHeader>
				<CardContent className="space-y-2 p-2">
					{deleteError ? (
						<p className="text-destructive px-2 pt-1 text-[11px]" role="alert">
							{deleteError}
						</p>
					) : null}
					{body}
				</CardContent>
			</Card>

			<DeleteConfirmationDialog
				cancelLabel={tCommon("cancel")}
				confirmLabel={t("deleteDialog.confirm")}
				description={t("deleteDialog.description", {
					title: threadToDelete?.title ?? "",
				})}
				onConfirm={() => {
					if (threadToDelete) {
						onDeleteThread(threadToDelete.id);
						setThreadToDelete(null);
					}
				}}
				onOpenChange={(open) => {
					if (!open) {
						setThreadToDelete(null);
					}
				}}
				open={Boolean(threadToDelete)}
				processingLabel={tCommon("processing")}
				title={t("deleteDialog.title")}
			/>
		</aside>
	);
}

export function WorkspaceWalletCard({
	canManageBilling = false,
	wallet,
	isError,
}: {
	canManageBilling?: boolean;
	wallet?: WorkspaceWallet;
	isError: boolean;
}) {
	const t = useTranslations("Ai.wallet");
	const tCommon = useTranslations("Ai.common");
	const locale = useLocale();
	const dateFormatter = useMemo(
		() =>
			new Intl.DateTimeFormat(locale, {
				dateStyle: "medium",
				timeZone: "UTC",
			}),
		[locale]
	);
	const deltaFormatter = useMemo(
		() => new Intl.NumberFormat(locale, { signDisplay: "exceptZero" }),
		[locale]
	);

	return (
		<Card className="border-border/60 bg-card/70 gap-0 py-0 shadow-xs backdrop-blur-xs">
			<CardHeader className="border-border/60 flex flex-row items-center justify-between border-b px-4 py-3">
				<CardTitle className="text-sm font-semibold">{t("title")}</CardTitle>
				{canManageBilling ? (
					<Link
						className="text-primary text-xs font-medium hover:underline"
						href="/settings/workspace/billing"
					>
						{t("buyCredits")}
					</Link>
				) : null}
			</CardHeader>
			<CardContent className="space-y-2 p-3.5 text-xs">
				{wallet ? (
					<>
						<p className="text-lg font-semibold tabular-nums">
							{t("balance", { count: wallet.balance })}
						</p>
						<p className="text-muted-foreground">{t("chatFree")}</p>
						<details>
							<summary className="cursor-pointer font-medium">
								{t("recentActivity")}
							</summary>
							{wallet.entries.length ? (
								<ul className="divide-border mt-2 divide-y">
									{wallet.entries.map((entry) => (
										<li
											className="flex justify-between gap-2 py-1.5"
											key={entry.id}
										>
											<div>
												<p>{t(`entries.${entry.kind}`)}</p>
												<time
													className="text-muted-foreground"
													dateTime={entry.createdAt}
												>
													{formatLocalizedUtcDate(
														entry.createdAt,
														dateFormatter,
														tCommon("unknownDate")
													)}
												</time>
											</div>
											<span className="tabular-nums" dir="ltr">
												{deltaFormatter.format(entry.delta)}
											</span>
										</li>
									))}
								</ul>
							) : (
								<p className="text-muted-foreground mt-2">
									{t("emptyActivity")}
								</p>
							)}
						</details>
					</>
				) : (
					<p className="text-muted-foreground" role="status">
						{isError ? t("unavailable") : t("loading")}
					</p>
				)}
			</CardContent>
		</Card>
	);
}

function BriefOutcomeNotice({
	onDiscard,
	outcome,
}: {
	onDiscard?: () => void;
	outcome: BriefRequestOutcome | undefined;
}) {
	const t = useTranslations("Ai.brief");

	if (!outcome || outcome.status === "success") {
		return null;
	}
	if (outcome.status === "rejected") {
		return (
			<p className="text-destructive text-xs" role="alert">
				{outcome.message}
			</p>
		);
	}
	return (
		<div>
			<div className="text-muted-foreground space-y-1 text-xs" role="status">
				<p>{t(`recovery.${outcome.status}`)}</p>
				<p>
					{t.rich("requestId", {
						id: (chunks) => (
							<code className="break-all" dir="ltr">
								{chunks}
							</code>
						),
						requestId: outcome.requestId,
					})}
				</p>
			</div>
			{onDiscard ? (
				<Button onClick={onDiscard} size="sm" type="button" variant="ghost">
					{t("discardRetry")}
				</Button>
			) : null}
		</div>
	);
}

interface WorkspaceBriefCardProps {
	activeOrgId?: string;
	canExecuteAi: boolean;
	creditCost?: number;
	isConfigured: boolean;
	modelId?: string;
	onSettled: () => void;
}

export function WorkspaceBriefCard({
	activeOrgId,
	canExecuteAi,
	creditCost,
	isConfigured,
	modelId,
	onSettled,
}: WorkspaceBriefCardProps) {
	const t = useTranslations("Ai.brief");
	const [result, setResult] = useState<
		{ outcome: BriefRequestOutcome; retryRequest?: BriefRequest } | undefined
	>(undefined);
	const [isPending, setIsPending] = useState(false);
	const inFlightRef = useRef<boolean>(false);

	const runBrief = async (request: BriefRequest, retry: boolean) => {
		if (inFlightRef.current || !activeOrgId) {
			return;
		}
		inFlightRef.current = true;
		setIsPending(true);
		setResult(undefined);
		try {
			const outcome = await attemptWorkspaceBrief(
				request,
				async ({ id, modelId: requestedModelId }) =>
					parseApiResponse<WorkspaceBriefResponse>(
						await client.api.ai.workflows["workspace-brief"].$post(
							{ json: { modelId: requestedModelId } },
							{
								headers: {
									...orgHeadersInit(activeOrgId)?.headers,
									"Idempotency-Key": id,
									"X-Request-Id": id,
								},
							}
						)
					),
				async (operationId) =>
					parseApiResponse<AiChargeStatus>(
						await client.api.ai.operations[":operationId"].$get(
							{ param: { operationId } },
							orgHeadersInit(activeOrgId)
						)
					),
				retry
			);
			setResult({
				outcome,
				retryRequest:
					outcome.status === "not_recorded" || outcome.status === "unknown"
						? request
						: undefined,
			});
		} finally {
			inFlightRef.current = false;
			setIsPending(false);
			onSettled();
		}
	};

	const outcome = result?.outcome;
	const retryRequest = result?.retryRequest;
	const data = outcome?.status === "success" ? outcome.data : undefined;
	const generateLabel =
		creditCost === undefined
			? t("generate")
			: t("generateWithCost", { count: creditCost });
	const idleLabel = retryRequest ? t("retrySameRequest") : generateLabel;
	const actionLabel = isPending ? t("working") : idleLabel;

	return (
		<Card className="border-border/60 bg-card/70 gap-0 py-0 shadow-xs backdrop-blur-xs">
			<CardHeader className="border-border/60 flex flex-row items-center justify-between border-b px-4 py-3">
				<CardTitle className="text-sm font-semibold">{t("title")}</CardTitle>
				<Badge appearance="light" size="sm" variant="secondary">
					{t("badge")}
				</Badge>
			</CardHeader>
			<CardContent className="space-y-3 p-3.5 text-xs">
				<p className="text-muted-foreground leading-relaxed">
					{t("description")}
				</p>
				<Button
					className="w-full"
					disabled={!(isConfigured && canExecuteAi) || isPending}
					onClick={() =>
						void (retryRequest
							? runBrief(retryRequest, true)
							: runBrief({ id: crypto.randomUUID(), modelId }, false))
					}
					size="sm"
					type="button"
					variant="outline"
				>
					{isPending ? (
						<Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
					) : (
						<Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
					)}
					{actionLabel}
				</Button>
				<BriefOutcomeNotice
					onDiscard={retryRequest ? () => setResult(undefined) : undefined}
					outcome={outcome}
				/>
				{data ? (
					<div className="border-border/60 bg-muted/40 space-y-2.5 rounded-lg border p-2.5 text-[11px]">
						<div className="text-foreground font-medium">
							{t("metricsSummary", {
								files: t("fileCount", {
									count: data.metrics.committedUploadCount,
								}),
								members: t("memberCount", { count: data.metrics.memberCount }),
								organization: data.metrics.organizationName,
							})}
						</div>
						<div className="text-muted-foreground space-y-1.5 text-xs leading-relaxed">
							{renderSafeMarkdown(data.summary, "workspace-brief", {
								className: "space-y-1.5 text-xs leading-relaxed",
								mode: "static",
							})}
						</div>
						{[
							{ items: data.highlights, title: t("sections.highlights") },
							{ items: data.risks, title: t("sections.risks") },
							{
								items: data.recommendedActions,
								title: t("sections.recommendedActions"),
							},
						].map(({ items, title }) =>
							items && items.length > 0 ? (
								<div className="space-y-1 pt-1" key={title}>
									<div className="text-foreground font-medium">{title}</div>
									<ul className="text-muted-foreground list-disc space-y-0.5 ps-4">
										{items.map((item) => (
											<li key={item}>{item}</li>
										))}
									</ul>
								</div>
							) : null
						)}
					</div>
				) : null}
			</CardContent>
		</Card>
	);
}
