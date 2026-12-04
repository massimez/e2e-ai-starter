"use client";

import { useQuery } from "@tanstack/react-query";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { DeleteConfirmationDialog } from "@workspace/ui/components/delete-confirmation-dialog";
import {
	SettingsSection,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { Monitor, Smartphone, Tablet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useMemo } from "react";
import { toast } from "sonner";
import { authClient, useSession } from "@/lib/auth-client";
import { parseSessionDevice } from "@/lib/session-device";
import { useAuthModal } from "@/providers/auth-provider";

const deviceIcons = { desktop: Monitor, mobile: Smartphone, tablet: Tablet };

function ActiveSessionList({
	currentId,
	revoke,
	sessions,
	signedInDate,
	t,
	tCommon,
}: {
	currentId: string | undefined;
	revoke: (token?: string) => Promise<void>;
	sessions: readonly {
		createdAt: Date | string;
		id: string;
		ipAddress?: string | null;
		token: string;
		userAgent?: string | null;
	}[];
	signedInDate: Intl.DateTimeFormat;
	t: ReturnType<typeof useTranslations<"AccountSettings.security.sessions">>;
	tCommon: ReturnType<typeof useTranslations<"AccountSettings.common">>;
}) {
	return (
		<ul className="divide-border divide-y">
			{sessions.map((session) => {
				const device = parseSessionDevice(session.userAgent);
				const Icon = deviceIcons[device.type];
				const isCurrent = session.id === currentId;
				const started = new Date(session.createdAt);
				const formattedDate = signedInDate.format(started);
				let deviceLabel: string;
				if (device.browser && device.os) {
					deviceLabel = t("deviceOnOs", {
						browser: device.browser,
						os: device.os,
					});
				} else {
					deviceLabel = device.browser ?? device.os ?? t("unknownDevice");
				}
				return (
					<li
						className="flex items-center gap-3 px-4 py-3 sm:px-6"
						key={session.id}
					>
						<Icon
							aria-hidden="true"
							className="text-muted-foreground size-5 shrink-0"
						/>
						<div className="min-w-0 flex-1">
							<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
								<span className="text-sm font-medium">{deviceLabel}</span>
								{isCurrent && (
									<Badge variant="secondary">{t("currentSession")}</Badge>
								)}
							</div>
							<p className="text-muted-foreground mt-0.5 text-xs leading-relaxed wrap-anywhere">
								{t.rich("signedInAt", {
									date: formattedDate,
									time: (chunks) => (
										<time dateTime={started.toISOString()}>{chunks}</time>
									),
								})}
								{session.ipAddress ? (
									<>
										{" · "}
										<bdi dir="ltr">
											{t("ipAddress", { ip: session.ipAddress })}
										</bdi>
									</>
								) : null}
							</p>
						</div>
						{!isCurrent && (
							<DeleteConfirmationDialog
								cancelLabel={tCommon("cancel")}
								confirmLabel={t("signOut")}
								description={t("signOutSessionDescription", {
									device: deviceLabel,
								})}
								onConfirm={() => revoke(session.token)}
								processingLabel={tCommon("processing")}
								title={t("signOutSessionTitle")}
							>
								<Button
									aria-label={t("signOutSessionAria", {
										date: formattedDate,
										device: deviceLabel,
									})}
									size="sm"
									variant="ghost"
								>
									{t("signOut")}
								</Button>
							</DeleteConfirmationDialog>
						)}
					</li>
				);
			})}
		</ul>
	);
}

export function ActiveSessions() {
	const locale = useLocale();
	const t = useTranslations("AccountSettings.security.sessions");
	const tCommon = useTranslations("AccountSettings.common");
	const signedInDate = useMemo(
		() =>
			new Intl.DateTimeFormat(locale, {
				dateStyle: "medium",
				timeStyle: "short",
			}),
		[locale]
	);
	const {
		data: current,
		isPending,
		error: sessionError,
		refetch: refreshSession,
	} = useSession();
	const { openSignIn } = useAuthModal();
	const currentId = current?.session.id;
	const query = useQuery({
		queryKey: ["active-sessions", currentId],
		enabled: Boolean(currentId),
		gcTime: 0,
		staleTime: 0,
		refetchOnWindowFocus: true,
		retry: false,
		queryFn: async ({ signal }) => {
			const { data, error } = await authClient.listSessions({
				fetchOptions: { cache: "no-store", signal },
			});
			if (error?.code === "SESSION_NOT_FRESH" || error?.status === 401) {
				return null;
			}
			if (error) {
				throw new Error(error.message || t("loadError"));
			}
			return data.toSorted(
				(a, b) =>
					Number(b.id === currentId) - Number(a.id === currentId) ||
					new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
			);
		},
	});

	async function revoke(token?: string) {
		try {
			const result =
				token === undefined
					? await authClient.revokeOtherSessions()
					: await authClient.revokeSession({ token });
			if (result.error) {
				throw new Error(result.error.message || t("signOutError"));
			}
			toast.success(
				token === undefined
					? t("otherSessionsSignedOut")
					: t("sessionSignedOut")
			);
			await query.refetch();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : t("signOutError"));
			throw error;
		}
	}

	const sessions = query.data ?? [];
	const requiresSignIn =
		!(isPending || current || sessionError) || query.data === null;
	const hasOthers = sessions.some((session) => session.id !== currentId);
	let content: ReactNode;
	if (requiresSignIn) {
		content = (
			<div className="space-y-2 p-5">
				<p className="text-sm">{t("signInRequired")}</p>
				<Button
					onClick={() =>
						openSignIn({
							socialRedirectTo: "/settings/account/security",
							onSuccess: async () => {
								await refreshSession();
							},
						})
					}
					size="sm"
					variant="outline"
				>
					{t("signInAgain")}
				</Button>
			</div>
		);
	} else if (query.isError || sessionError) {
		content = (
			<div className="space-y-2 p-5">
				<p className="text-sm" role="alert">
					{t("loadError")}
				</p>
				<Button
					onClick={() =>
						sessionError ? void refreshSession() : void query.refetch()
					}
					size="sm"
					variant="outline"
				>
					{tCommon("tryAgain")}
				</Button>
			</div>
		);
	} else if (isPending || query.isPending) {
		content = (
			<p className="text-muted-foreground p-5 text-sm" role="status">
				{t("loading")}
			</p>
		);
	} else if (sessions.length) {
		content = (
			<ActiveSessionList
				currentId={currentId}
				revoke={revoke}
				sessions={sessions}
				signedInDate={signedInDate}
				t={t}
				tCommon={tCommon}
			/>
		);
	} else {
		content = <p className="text-muted-foreground p-5 text-sm">{t("empty")}</p>;
	}

	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					currentId && query.isSuccess && hasOthers ? (
						<DeleteConfirmationDialog
							cancelLabel={tCommon("cancel")}
							confirmLabel={t("signOutOthers")}
							description={t("signOutOthersDescription")}
							onConfirm={() => revoke()}
							processingLabel={tCommon("processing")}
							title={t("signOutOthersTitle")}
						>
							<Button size="sm" variant="outline">
								{t("signOutOthers")}
							</Button>
						</DeleteConfirmationDialog>
					) : undefined
				}
				description={t("description")}
				title={t("title")}
			/>
			{content}
		</SettingsSection>
	);
}
