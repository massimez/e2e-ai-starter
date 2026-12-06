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
import { type ReactNode, useMemo } from "react";
import { parseSessionDevice } from "../session-device";

export const ACTIVE_SESSIONS_QUERY_KEY = "active-sessions";

const DEVICE_ICONS = {
	desktop: Monitor,
	mobile: Smartphone,
	tablet: Tablet,
} as const;

export interface SessionRecordLike {
	createdAt: Date | string;
	id: string;
	ipAddress?: string | null;
	token: string;
	userAgent?: string | null;
}

export interface ActiveSessionsClientLike {
	listSessions: (options?: {
		fetchOptions?: { cache?: RequestCache; signal?: AbortSignal };
	}) => Promise<{
		data: SessionRecordLike[] | null;
		error: { code?: string; message?: string; status?: number } | null;
	}>;
	revokeOtherSessions: () => Promise<{
		error: { message?: string } | null;
	}>;
	revokeSession: (input: { token: string }) => Promise<{
		error: { message?: string } | null;
	}>;
}

export interface ActiveSessionsUseSessionResult {
	data: { session: { id: string } } | null;
	error?: unknown;
	isPending: boolean;
	refetch: () => Promise<unknown>;
}

export interface ActiveSessionsLabels {
	cancel: string;
	currentSession: string;
	description: string;
	empty: string;
	formatDevice: (browser: string, os: string) => string;
	formatIpAddress: (ip: string) => string;
	formatSignedInAt: (date: string, timeElement: ReactNode) => ReactNode;
	formatSignOutSessionAria: (device: string, date: string) => string;
	formatSignOutSessionDescription: (device: string) => string;
	loadError: string;
	loading: string;
	otherSessionsSignedOut: string;
	processing: string;
	sessionSignedOut: string;
	signInAgain: string;
	signInRequired: string;
	signOut: string;
	signOutError: string;
	signOutOthers: string;
	signOutOthersDescription: string;
	signOutOthersTitle: string;
	signOutSessionTitle: string;
	title: string;
	tryAgain: string;
	unknownDevice: string;
}

const DEFAULT_ACTIVE_SESSIONS_LABELS: ActiveSessionsLabels = {
	cancel: "Cancel",
	currentSession: "Current session",
	description: "Devices currently signed in to your account.",
	empty: "No active sessions found.",
	formatDevice: (browser, os) => `${browser} on ${os}`,
	formatIpAddress: (ip) => `IP ${ip}`,
	formatSignedInAt: (_date, timeElement) => <>Signed in {timeElement}</>,
	formatSignOutSessionAria: (device, date) =>
		`Sign out ${device} signed in ${date}`,
	formatSignOutSessionDescription: (device) =>
		`Sign out ${device}? That device will need to sign in again.`,
	loadError: "Could not load active sessions.",
	loading: "Loading active sessions...",
	otherSessionsSignedOut: "Signed out all other sessions.",
	processing: "Signing out...",
	sessionSignedOut: "Session signed out.",
	signInAgain: "Sign in again",
	signInRequired: "Please sign in again to manage active sessions.",
	signOut: "Sign out",
	signOutError: "Could not sign out session.",
	signOutOthers: "Sign out other devices",
	signOutOthersDescription:
		"Sign out all other devices except this one? They will need to sign in again.",
	signOutOthersTitle: "Sign out all other sessions?",
	signOutSessionTitle: "Sign out session?",
	title: "Active Sessions",
	tryAgain: "Try again",
	unknownDevice: "Unknown device",
};

function ActiveSessionList({
	currentId,
	labels,
	revoke,
	sessions,
	signedInDate,
}: {
	currentId: string | undefined;
	labels: ActiveSessionsLabels;
	revoke: (token?: string) => Promise<void>;
	sessions: readonly SessionRecordLike[];
	signedInDate: Intl.DateTimeFormat;
}) {
	return (
		<ul className="divide-border divide-y">
			{sessions.map((session) => {
				const device = parseSessionDevice(session.userAgent);
				const Icon = DEVICE_ICONS[device.type];
				const isCurrent = session.id === currentId;
				const started = new Date(session.createdAt);
				const formattedDate = Number.isNaN(started.getTime())
					? ""
					: signedInDate.format(started);
				const deviceLabel =
					device.browser && device.os
						? labels.formatDevice(device.browser, device.os)
						: (device.browser ?? device.os ?? labels.unknownDevice);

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
								{isCurrent ? (
									<Badge variant="secondary">{labels.currentSession}</Badge>
								) : null}
							</div>
							<p className="text-muted-foreground mt-0.5 text-xs leading-relaxed wrap-anywhere">
								{formattedDate
									? labels.formatSignedInAt(
											formattedDate,
											<time dateTime={started.toISOString()}>
												{formattedDate}
											</time>
										)
									: null}
								{session.ipAddress ? (
									<>
										{formattedDate ? " · " : null}
										<bdi dir="ltr">
											{labels.formatIpAddress(session.ipAddress)}
										</bdi>
									</>
								) : null}
							</p>
						</div>
						{isCurrent ? null : (
							<DeleteConfirmationDialog
								cancelLabel={labels.cancel}
								confirmLabel={labels.signOut}
								description={labels.formatSignOutSessionDescription(
									deviceLabel
								)}
								onConfirm={() => revoke(session.token)}
								processingLabel={labels.processing}
								title={labels.signOutSessionTitle}
							>
								<Button
									aria-label={labels.formatSignOutSessionAria(
										deviceLabel,
										formattedDate
									)}
									size="sm"
									variant="ghost"
								>
									{labels.signOut}
								</Button>
							</DeleteConfirmationDialog>
						)}
					</li>
				);
			})}
		</ul>
	);
}

export interface ActiveSessionsSettingsProps {
	authClient: ActiveSessionsClientLike;
	initialCurrentSessionId?: string;
	labels?: Partial<ActiveSessionsLabels>;
	locale?: string;
	onReauthRequired?: (refreshSession: () => Promise<unknown>) => void;
	toast: {
		error: (message: string) => void;
		success: (message: string) => void;
	};
	useSession: () => ActiveSessionsUseSessionResult;
}

export function ActiveSessionsSettingsSection({
	authClient,
	initialCurrentSessionId,
	labels: labelsOverride,
	locale = "en",
	onReauthRequired,
	toast,
	useSession,
}: ActiveSessionsSettingsProps) {
	const labels = useMemo(
		() => ({ ...DEFAULT_ACTIVE_SESSIONS_LABELS, ...labelsOverride }),
		[labelsOverride]
	);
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

	const currentId = current?.session.id ?? initialCurrentSessionId;
	const query = useQuery({
		enabled: Boolean(currentId),
		gcTime: 0,
		queryFn: async ({ signal }) => {
			const { data, error } = await authClient.listSessions({
				fetchOptions: { cache: "no-store", signal },
			});
			if (error?.code === "SESSION_NOT_FRESH" || error?.status === 401) {
				return null;
			}
			if (error) {
				throw new Error(error.message || labels.loadError);
			}
			return (data ?? []).toSorted(
				(a, b) =>
					Number(b.id === currentId) - Number(a.id === currentId) ||
					new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
			);
		},
		queryKey: [ACTIVE_SESSIONS_QUERY_KEY, currentId],
		refetchOnWindowFocus: true,
		retry: false,
		staleTime: 0,
	});

	async function revoke(token?: string) {
		try {
			const result =
				token === undefined
					? await authClient.revokeOtherSessions()
					: await authClient.revokeSession({ token });
			if (result.error) {
				throw new Error(result.error.message || labels.signOutError);
			}
			toast.success(
				token === undefined
					? labels.otherSessionsSignedOut
					: labels.sessionSignedOut
			);
			await query.refetch();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : labels.signOutError);
			throw error;
		}
	}

	const sessions = query.data ?? [];
	const requiresSignIn =
		!(isPending || currentId || sessionError) || query.data === null;
	const hasOthers = sessions.some((session) => session.id !== currentId);

	let content: ReactNode;
	if (requiresSignIn) {
		content = (
			<div className="space-y-2 p-5">
				<p className="text-sm">{labels.signInRequired}</p>
				{onReauthRequired ? (
					<Button
						onClick={() => onReauthRequired(refreshSession)}
						size="sm"
						variant="outline"
					>
						{labels.signInAgain}
					</Button>
				) : null}
			</div>
		);
	} else if (query.isError || sessionError) {
		content = (
			<div className="space-y-2 p-5">
				<p className="text-sm" role="alert">
					{labels.loadError}
				</p>
				<Button
					onClick={() =>
						sessionError ? void refreshSession() : void query.refetch()
					}
					size="sm"
					variant="outline"
				>
					{labels.tryAgain}
				</Button>
			</div>
		);
	} else if ((!currentId && isPending) || query.isPending) {
		content = (
			<p className="text-muted-foreground p-5 text-sm" role="status">
				{labels.loading}
			</p>
		);
	} else if (sessions.length > 0) {
		content = (
			<ActiveSessionList
				currentId={currentId}
				labels={labels}
				revoke={revoke}
				sessions={sessions}
				signedInDate={signedInDate}
			/>
		);
	} else {
		content = (
			<p className="text-muted-foreground p-5 text-sm">{labels.empty}</p>
		);
	}

	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					currentId && query.isSuccess && hasOthers ? (
						<DeleteConfirmationDialog
							cancelLabel={labels.cancel}
							confirmLabel={labels.signOutOthers}
							description={labels.signOutOthersDescription}
							onConfirm={() => revoke()}
							processingLabel={labels.processing}
							title={labels.signOutOthersTitle}
						>
							<Button size="sm" variant="outline">
								{labels.signOutOthers}
							</Button>
						</DeleteConfirmationDialog>
					) : undefined
				}
				description={labels.description}
				title={labels.title}
			/>
			{content}
		</SettingsSection>
	);
}
