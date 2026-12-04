"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import {
	AlertTriangle,
	Building2,
	CheckCircle2,
	Loader2,
	LogIn,
	MailCheck,
	XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { authClient, useSession } from "@/lib/auth-client";
import { syncOrganizationClientState } from "@/lib/organization-hooks";
import { useAuthModal } from "@/providers/auth-provider";

interface InvitationSummary {
	email: string;
	expiresAt?: string | Date;
	id: string;
	inviterEmail?: string;
	organizationName?: string;
	organizationSlug?: string;
	role: string;
	status: string;
}

class InvitationError extends Error {
	readonly code?: string;

	constructor(code?: string) {
		super("Invitation request failed");
		this.code = code;
	}
}

function getInvitationErrorMessage(
	error: unknown,
	t: ReturnType<typeof useTranslations<"Invitation">>,
	fallback: string
) {
	if (error instanceof InvitationError) {
		switch (error.code) {
			case "INVITATION_NOT_FOUND":
				return t("unavailableDescription");
			case "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION":
				return t("wrongRecipient");
			case "EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION":
			case "EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION":
				return t("verifyEmail");
			default:
				break;
		}
	}
	return fallback;
}

async function fetchInvitationDetails(
	invitationId: string
): Promise<InvitationSummary> {
	const res = await authClient.organization.getInvitation({
		query: { id: invitationId },
	});
	if (res.error || !res.data) {
		throw new InvitationError(res.error?.code);
	}
	return res.data as unknown as InvitationSummary;
}

function InvitationReview({
	handleAccept,
	handleDecline,
	hasEmailMismatch,
	invitation,
	isProcessing,
	signedInEmail,
	t,
}: {
	handleAccept: () => void;
	handleDecline: () => void;
	hasEmailMismatch: boolean;
	invitation: InvitationSummary | null;
	isProcessing: boolean;
	signedInEmail: string;
	t: ReturnType<typeof useTranslations<"Invitation">>;
}) {
	return (
		<Card className="w-full max-w-md">
			<CardHeader>
				<div className="bg-primary/10 text-primary mb-2 flex h-11 w-11 items-center justify-center rounded-xl">
					<Building2 aria-hidden="true" className="h-6 w-6" />
				</div>
				<CardTitle className="text-xl">{t("title")}</CardTitle>
				<CardDescription>
					{invitation?.organizationName
						? t("join", { organization: invitation.organizationName })
						: t("review")}
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3 text-sm">
				<div className="bg-muted/40 space-y-2 rounded-xl border p-4">
					{invitation?.organizationName ? (
						<div className="flex items-center justify-between gap-3">
							<span className="text-muted-foreground">{t("organization")}</span>
							<span className="font-semibold">
								{invitation.organizationName}
							</span>
						</div>
					) : null}
					{invitation?.email ? (
						<div className="flex items-center justify-between gap-3">
							<span className="text-muted-foreground">{t("invitedEmail")}</span>
							<bdi className="truncate font-medium">{invitation.email}</bdi>
						</div>
					) : null}
					<div className="flex items-center justify-between gap-3">
						<span className="text-muted-foreground">{t("signedInAs")}</span>
						<bdi className="truncate font-medium">{signedInEmail}</bdi>
					</div>
					{invitation?.role ? (
						<div className="flex items-center justify-between gap-3">
							<span className="text-muted-foreground">{t("assignedRole")}</span>
							<Badge className="capitalize" variant="outline">
								{t("role", { role: invitation.role })}
							</Badge>
						</div>
					) : null}
				</div>

				{hasEmailMismatch ? (
					<div
						className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300"
						role="alert"
					>
						<AlertTriangle
							aria-hidden="true"
							className="mt-0.5 h-4 w-4 shrink-0"
						/>
						<p className="leading-relaxed">
							{t.rich("emailMismatch", {
								invited: invitation?.email ?? "",
								signedIn: signedInEmail,
								address: (value) => (
									<bdi className="font-semibold">{value}</bdi>
								),
							})}
						</p>
					</div>
				) : null}
			</CardContent>
			<CardFooter className="flex flex-col gap-2.5 sm:flex-row">
				<Button
					className="w-full gap-2 sm:flex-1"
					disabled={isProcessing}
					onClick={() => void handleAccept()}
					type="button"
					variant="primary"
				>
					{isProcessing ? (
						<Loader2 className="h-4 w-4 animate-spin" />
					) : (
						<CheckCircle2 className="h-4 w-4" />
					)}
					{t("accept")}
				</Button>
				<Button
					className="w-full sm:w-auto"
					disabled={isProcessing}
					onClick={() => void handleDecline()}
					type="button"
					variant="ghost"
				>
					{t("decline")}
				</Button>
			</CardFooter>
		</Card>
	);
}

function SignInForInvitation({
	callbackUrl,
	openSignIn,
	openSignUp,
	router,
	t,
}: {
	callbackUrl: string;
	openSignIn: ReturnType<typeof useAuthModal>["openSignIn"];
	openSignUp: ReturnType<typeof useAuthModal>["openSignUp"];
	router: ReturnType<typeof useRouter>;
	t: ReturnType<typeof useTranslations<"Invitation">>;
}) {
	return (
		<Card className="w-full max-w-md">
			<CardHeader>
				<div className="bg-primary/10 text-primary mb-2 flex h-11 w-11 items-center justify-center rounded-xl">
					<MailCheck className="h-6 w-6" />
				</div>
				<CardTitle className="text-xl">{t("signInTitle")}</CardTitle>
				<CardDescription>{t("signInDescription")}</CardDescription>
			</CardHeader>
			<CardFooter className="flex flex-col gap-2.5 sm:flex-row">
				<Button
					className="w-full gap-2 sm:flex-1"
					onClick={() =>
						openSignIn({
							onSuccess: () => router.refresh(),
							socialRedirectTo: callbackUrl,
						})
					}
					type="button"
					variant="primary"
				>
					<LogIn aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
					{t("signIn")}
				</Button>
				<Button
					className="w-full sm:flex-1"
					onClick={() =>
						openSignUp({
							onSuccess: () => router.refresh(),
							socialRedirectTo: callbackUrl,
						})
					}
					type="button"
					variant="outline"
				>
					{t("createAccount")}
				</Button>
			</CardFooter>
		</Card>
	);
}

export function AcceptInvitationContent() {
	const t = useTranslations("Invitation");
	const router = useRouter();
	const searchParams = useSearchParams();
	const queryClient = useQueryClient();
	const { data: session, isPending: isSessionPending } = useSession();
	const { openSignIn, openSignUp } = useAuthModal();

	const invitationId =
		searchParams.get("invitationId") || searchParams.get("id") || "";

	const invitationQuery = useQuery<InvitationSummary, Error>({
		enabled: Boolean(invitationId && session?.user),
		queryFn: () => fetchInvitationDetails(invitationId),
		queryKey: ["invitation", invitationId],
		retry: false,
	});

	const acceptMutation = useMutation<void, Error>({
		mutationFn: async () => {
			const res = await authClient.organization.acceptInvitation({
				invitationId,
			});
			if (res.error) {
				throw new InvitationError(res.error.code);
			}
			const acceptedOrgId = (
				res.data as { invitation?: { organizationId?: string } } | null
			)?.invitation?.organizationId;
			if (acceptedOrgId) {
				await authClient.organization.setActive({
					organizationId: acceptedOrgId,
				});
			}
			await syncOrganizationClientState(queryClient);
		},
		onError: (error) => {
			toast.error(getInvitationErrorMessage(error, t, t("acceptError")));
		},
		onSuccess: () => {
			toast.success(t("accepted"));
			router.push("/dashboard");
			router.refresh();
		},
	});

	const declineMutation = useMutation<void, Error>({
		mutationFn: async () => {
			const res = await authClient.organization.rejectInvitation({
				invitationId,
			});
			if (res.error) {
				throw new InvitationError(res.error.code);
			}
		},
		onError: (error) => {
			toast.error(getInvitationErrorMessage(error, t, t("declineError")));
		},
		onSuccess: () => {
			toast.info(t("declined"));
			router.push("/");
		},
	});

	const invitation = invitationQuery.data ?? null;
	const loadError = invitationQuery.error;
	const isLoadingInvite = Boolean(session?.user) && invitationQuery.isPending;
	const isProcessing = acceptMutation.isPending || declineMutation.isPending;

	const handleAccept = () => {
		if (!invitationId || isProcessing) {
			return;
		}
		acceptMutation.mutate();
	};

	const handleDecline = () => {
		if (!invitationId || isProcessing) {
			return;
		}
		declineMutation.mutate();
	};

	if (!invitationId) {
		return (
			<Card className="w-full max-w-md">
				<CardHeader>
					<CardTitle className="flex items-center gap-2 text-lg">
						<XCircle className="text-destructive h-5 w-5" />
						{t("missingTitle")}
					</CardTitle>
					<CardDescription>{t("missingDescription")}</CardDescription>
				</CardHeader>
				<CardFooter>
					<Button asChild className="w-full" variant="outline">
						<Link href="/">{t("home")}</Link>
					</Button>
				</CardFooter>
			</Card>
		);
	}

	if (isSessionPending || isLoadingInvite) {
		return (
			<Card className="w-full max-w-md">
				<CardContent className="flex flex-col items-center justify-center gap-3 py-12">
					<Loader2 className="text-primary h-7 w-7 animate-spin" />
					<p className="text-muted-foreground text-sm">{t("verifying")}</p>
				</CardContent>
			</Card>
		);
	}

	if (!session?.user) {
		const callbackUrl = `/accept-invitation?invitationId=${encodeURIComponent(invitationId)}`;
		return (
			<SignInForInvitation
				callbackUrl={callbackUrl}
				openSignIn={openSignIn}
				openSignUp={openSignUp}
				router={router}
				t={t}
			/>
		);
	}

	if (loadError) {
		return (
			<Card className="w-full max-w-md">
				<CardHeader>
					<CardTitle className="flex items-center gap-2 text-lg">
						<XCircle className="text-destructive h-5 w-5" />
						{t("unavailable")}
					</CardTitle>
					<CardDescription>
						{getInvitationErrorMessage(
							loadError,
							t,
							t("unavailableDescription")
						)}
					</CardDescription>
				</CardHeader>
				<CardFooter className="flex gap-2">
					<Button asChild className="flex-1" variant="outline">
						<Link href="/dashboard">{t("dashboard")}</Link>
					</Button>
				</CardFooter>
			</Card>
		);
	}

	const hasEmailMismatch =
		Boolean(invitation?.email) &&
		session.user.email.toLowerCase() !== invitation?.email.toLowerCase();

	return (
		<InvitationReview
			handleAccept={handleAccept}
			handleDecline={handleDecline}
			hasEmailMismatch={hasEmailMismatch}
			invitation={invitation}
			isProcessing={isProcessing}
			signedInEmail={session.user.email}
			t={t}
		/>
	);
}
