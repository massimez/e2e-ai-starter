"use client";

import { Button } from "@workspace/ui/components/button";
import { DeleteConfirmationDialog } from "@workspace/ui/components/delete-confirmation-dialog";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
	SettingsPage,
	SettingsSection,
	SettingsSectionContent,
} from "@workspace/ui/components/settings-shell";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@workspace/ui/components/tabs";
import { Loader2, Mail, Plus, Search, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { getLocaleDirection } from "@/i18n/locales";
import {
	type OrganizationInvitation,
	type OrganizationMember,
	useCurrentOrganization,
	useOrganizationMutations,
	useOrganizationRoles,
} from "@/lib/organization-hooks";
import { InvitationsTable } from "./_components/invitations-table";
import { InviteMemberDialog } from "./_components/invite-member-dialog";
import { MembersTable } from "./_components/members-table";

function WorkspaceMembersSection({
	assignableRoles,
	canManageMembers,
	handleRoleChange,
	invitations,
	isOwner,
	locale,
	members,
	roleNameBySlug,
	currentUserId,
	setInvitationToCancel,
	setIsInviteOpen,
	setIsLeaveOpen,
	setMemberToRemove,
	t,
}: {
	assignableRoles: NonNullable<ReturnType<typeof useOrganizationRoles>["data"]>;
	canManageMembers: boolean;
	handleRoleChange: (memberId: string, role: string) => Promise<void>;
	invitations: OrganizationInvitation[];
	isOwner: boolean;
	locale: "en" | "fr" | "ar";
	members: OrganizationMember[];
	roleNameBySlug: Map<string, string>;
	currentUserId: string | undefined;
	setInvitationToCancel: React.Dispatch<
		React.SetStateAction<OrganizationInvitation | null>
	>;
	setIsInviteOpen: React.Dispatch<React.SetStateAction<boolean>>;
	setIsLeaveOpen: React.Dispatch<React.SetStateAction<boolean>>;
	setMemberToRemove: React.Dispatch<
		React.SetStateAction<OrganizationMember | null>
	>;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.members">>;
}) {
	const searchInputId = useId();
	const [searchQuery, setSearchQuery] = useState("");
	const query = searchQuery.toLowerCase();
	const filteredMembers = members.filter(
		(m) =>
			m.user.name.toLowerCase().includes(query) ||
			m.user.email.toLowerCase().includes(query) ||
			m.role.toLowerCase().includes(query)
	);
	const filteredInvitations = invitations.filter(
		(inv) =>
			inv.email.toLowerCase().includes(query) ||
			inv.role.toLowerCase().includes(query)
	);

	return (
		<SettingsSection>
			<SettingsSectionContent className="space-y-6">
				<Tabs defaultValue="members" dir={getLocaleDirection(locale)}>
					<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
						<TabsList className="bg-muted/40 p-1">
							<TabsTrigger className="gap-2 text-xs" value="members">
								<Users className="h-4 w-4" />
								{t("tabs.activeMembers", { count: members.length })}
							</TabsTrigger>
							<TabsTrigger className="gap-2 text-xs" value="invitations">
								<Mail className="h-4 w-4" />
								{t("tabs.pendingInvitations", { count: invitations.length })}
							</TabsTrigger>
						</TabsList>

						<div className="relative w-full sm:w-72">
							<Label className="sr-only" htmlFor={searchInputId}>
								{t("search.label")}
							</Label>
							<Search className="text-muted-foreground absolute inset-s-3 top-1/2 h-4 w-4 -translate-y-1/2" />
							<Input
								className="ps-9"
								id={searchInputId}
								onChange={(e) => setSearchQuery(e.target.value)}
								placeholder={t("search.placeholder")}
								value={searchQuery}
							/>
						</div>
					</div>

					<TabsContent className="pt-3" value="members">
						<MembersTable
							assignableRoles={assignableRoles}
							canManageMembers={canManageMembers}
							currentUserId={currentUserId}
							isOwner={isOwner}
							members={filteredMembers}
							onLeave={() => setIsLeaveOpen(true)}
							onRemove={setMemberToRemove}
							onRoleChange={handleRoleChange}
							roleNameBySlug={roleNameBySlug}
						/>
					</TabsContent>

					<TabsContent className="space-y-4 pt-3" value="invitations">
						{canManageMembers ? (
							<div className="flex justify-end">
								<Button
									className="gap-2"
									onClick={() => setIsInviteOpen(true)}
									size="sm"
									variant="outline"
								>
									<Plus className="h-4 w-4" />
									{t("inviteAnotherButton")}
								</Button>
							</div>
						) : null}

						<InvitationsTable
							canManageMembers={canManageMembers}
							invitations={filteredInvitations}
							onRevoke={setInvitationToCancel}
							roleNameBySlug={roleNameBySlug}
						/>
					</TabsContent>
				</Tabs>
			</SettingsSectionContent>
		</SettingsSection>
	);
}

function createMembershipActions({
	activeOrgId,
	cancelInvitation,
	invitationToCancel,
	inviteMember,
	leaveOrganization,
	memberToRemove,
	removeMember,
	setInvitationToCancel,
	setIsLeaveOpen,
	setMemberToRemove,
	updateMemberRole,
}: {
	activeOrgId: string | undefined;
	cancelInvitation: ReturnType<
		typeof useOrganizationMutations
	>["cancelInvitation"];
	invitationToCancel: OrganizationInvitation | null;
	inviteMember: ReturnType<typeof useOrganizationMutations>["inviteMember"];
	leaveOrganization: ReturnType<
		typeof useOrganizationMutations
	>["leaveOrganization"];
	memberToRemove: OrganizationMember | null;
	removeMember: ReturnType<typeof useOrganizationMutations>["removeMember"];
	setInvitationToCancel: React.Dispatch<
		React.SetStateAction<OrganizationInvitation | null>
	>;
	setIsLeaveOpen: React.Dispatch<React.SetStateAction<boolean>>;
	setMemberToRemove: React.Dispatch<
		React.SetStateAction<OrganizationMember | null>
	>;
	updateMemberRole: ReturnType<
		typeof useOrganizationMutations
	>["updateMemberRole"];
}) {
	const handleInvite = async (input: { email: string; role: string }) => {
		if (!activeOrgId) {
			return;
		}
		await inviteMember({
			email: input.email,
			organizationId: activeOrgId,
			role: input.role,
		});
	};

	const handleRoleChange = async (memberId: string, role: string) => {
		if (!activeOrgId) {
			return;
		}
		try {
			await updateMemberRole({
				memberId,
				organizationId: activeOrgId,
				role,
			});
		} catch {
			// Toast handled in mutation
		}
	};

	const handleConfirmRemove = async () => {
		if (!(activeOrgId && memberToRemove)) {
			return;
		}
		try {
			await removeMember({
				memberId: memberToRemove.id,
				organizationId: activeOrgId,
			});
			setMemberToRemove(null);
		} catch {
			// Toast handled in mutation
		}
	};

	const handleConfirmCancelInvite = async () => {
		if (!invitationToCancel) {
			return;
		}
		try {
			await cancelInvitation({
				invitationId: invitationToCancel.id,
				organizationId: activeOrgId,
			});
			setInvitationToCancel(null);
		} catch {
			// Toast handled in mutation
		}
	};

	const handleConfirmLeave = async () => {
		if (!activeOrgId) {
			return;
		}
		try {
			await leaveOrganization({
				organizationId: activeOrgId,
			});
			setIsLeaveOpen(false);
		} catch {
			// Toast handled in mutation
		}
	};
	return {
		handleConfirmCancelInvite,
		handleConfirmLeave,
		handleConfirmRemove,
		handleInvite,
		handleRoleChange,
	};
}

function useWorkspaceMemberRoleOptions({
	activeOrgId,
	isOwner,
}: {
	activeOrgId: string | undefined;
	isOwner: boolean;
}) {
	const rolesQuery = useOrganizationRoles(activeOrgId);
	const roles = rolesQuery.data ?? [];

	const assignableRoles = useMemo(
		() =>
			roles.filter(
				(role) => role.slug !== "owner" && (isOwner || role.slug !== "admin")
			),
		[isOwner, roles]
	);

	const defaultRoleSlug = useMemo(
		() =>
			assignableRoles.find((role) => role.isDefault)?.slug ??
			assignableRoles[0]?.slug ??
			"member",
		[assignableRoles]
	);

	const roleNameBySlug = useMemo(
		() => new Map(roles.map((role) => [role.slug, role.name])),
		[roles]
	);
	return { assignableRoles, defaultRoleSlug, roleNameBySlug };
}

function MembershipDialogs({
	assignableRoles,
	defaultRoleSlug,
	handleConfirmCancelInvite,
	handleConfirmLeave,
	handleConfirmRemove,
	handleInvite,
	invitationToCancel,
	isInviteOpen,
	isLeaveOpen,
	isOwner,
	isSubmitting,
	memberToRemove,
	setInvitationToCancel,
	setIsInviteOpen,
	setIsLeaveOpen,
	setMemberToRemove,
	t,
	tCommon,
}: {
	assignableRoles: NonNullable<ReturnType<typeof useOrganizationRoles>["data"]>;
	defaultRoleSlug: string;
	handleConfirmCancelInvite: () => Promise<void>;
	handleConfirmLeave: () => Promise<void>;
	handleConfirmRemove: () => Promise<void>;
	handleInvite: (input: { email: string; role: string }) => Promise<void>;
	invitationToCancel: OrganizationInvitation | null;
	isInviteOpen: boolean;
	isLeaveOpen: boolean;
	isOwner: boolean;
	isSubmitting: boolean;
	memberToRemove: OrganizationMember | null;
	setInvitationToCancel: React.Dispatch<
		React.SetStateAction<OrganizationInvitation | null>
	>;
	setIsInviteOpen: React.Dispatch<React.SetStateAction<boolean>>;
	setIsLeaveOpen: React.Dispatch<React.SetStateAction<boolean>>;
	setMemberToRemove: React.Dispatch<
		React.SetStateAction<OrganizationMember | null>
	>;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.members">>;
	tCommon: ReturnType<typeof useTranslations<"WorkspaceSettings.common">>;
}) {
	return (
		<>
			<InviteMemberDialog
				assignableRoles={assignableRoles}
				canAssignAdmin={isOwner}
				defaultRoleSlug={defaultRoleSlug}
				isSubmitting={isSubmitting}
				onInvite={handleInvite}
				onOpenChange={setIsInviteOpen}
				open={isInviteOpen}
			/>

			<DeleteConfirmationDialog
				cancelLabel={tCommon("cancel")}
				confirmLabel={t("dialogs.removeMember.confirm")}
				description={t("dialogs.removeMember.description", {
					email: memberToRemove?.user.email ?? "",
					name: memberToRemove?.user.name ?? "",
				})}
				onConfirm={handleConfirmRemove}
				onOpenChange={(open) => {
					if (!open) {
						setMemberToRemove(null);
					}
				}}
				open={Boolean(memberToRemove)}
				processingLabel={tCommon("processing")}
				title={t("dialogs.removeMember.title")}
			/>

			<DeleteConfirmationDialog
				cancelLabel={tCommon("cancel")}
				confirmLabel={t("dialogs.revokeInvite.confirm")}
				description={t("dialogs.revokeInvite.description", {
					email: invitationToCancel?.email ?? "",
				})}
				onConfirm={handleConfirmCancelInvite}
				onOpenChange={(open) => {
					if (!open) {
						setInvitationToCancel(null);
					}
				}}
				open={Boolean(invitationToCancel)}
				processingLabel={tCommon("processing")}
				title={t("dialogs.revokeInvite.title")}
			/>

			<DeleteConfirmationDialog
				cancelLabel={tCommon("cancel")}
				confirmLabel={t("dialogs.leaveWorkspace.confirm")}
				description={t("dialogs.leaveWorkspace.description")}
				onConfirm={handleConfirmLeave}
				onOpenChange={setIsLeaveOpen}
				open={isLeaveOpen}
				processingLabel={tCommon("processing")}
				title={t("dialogs.leaveWorkspace.title")}
			/>
		</>
	);
}

function useMemberMutations() {
	const router = useRouter();
	const tOrgToasts = useTranslations(
		"WorkspaceSettings.hookToasts.organization"
	);
	return useOrganizationMutations({
		messages: {
			cancelInvitationError: tOrgToasts("cancelInvitationError"),
			cancelInvitationSuccess: tOrgToasts("cancelInvitationSuccess"),
			inviteMemberError: tOrgToasts("inviteMemberError"),
			inviteMemberResent: (email) =>
				tOrgToasts("inviteMemberResent", { email }),
			inviteMemberSent: (email) => tOrgToasts("inviteMemberSent", { email }),
			leaveOrgError: tOrgToasts("leaveOrgError"),
			leaveOrgSuccess: tOrgToasts("leaveOrgSuccess"),
			removeMemberError: tOrgToasts("removeMemberError"),
			removeMemberSuccess: tOrgToasts("removeMemberSuccess"),
			updateMemberRoleError: tOrgToasts("updateMemberRoleError"),
			updateMemberRoleSuccess: tOrgToasts("updateMemberRoleSuccess"),
		},
		onSuccessNavigate: (path) => router.push(path),
	});
}

export default function MembersSettingsPage() {
	const t = useTranslations("WorkspaceSettings.members");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const locale = useLocale();

	const {
		fullOrg,
		activeOrgId,
		canManageMembers,
		isLoading,
		isOwner,
		session,
	} = useCurrentOrganization();

	const {
		inviteMember,
		cancelInvitation,
		updateMemberRole,
		removeMember,
		leaveOrganization,
		isSubmitting,
	} = useMemberMutations();

	const { assignableRoles, defaultRoleSlug, roleNameBySlug } =
		useWorkspaceMemberRoleOptions({ activeOrgId, isOwner });

	const [isInviteOpen, setIsInviteOpen] = useState(false);
	const [memberToRemove, setMemberToRemove] =
		useState<OrganizationMember | null>(null);
	const [invitationToCancel, setInvitationToCancel] =
		useState<OrganizationInvitation | null>(null);
	const [isLeaveOpen, setIsLeaveOpen] = useState(false);

	const members = fullOrg?.members ?? [];
	const invitations = (fullOrg?.invitations ?? []).filter(
		(inv) => inv.status === "pending"
	);

	const {
		handleConfirmCancelInvite,
		handleConfirmLeave,
		handleConfirmRemove,
		handleInvite,
		handleRoleChange,
	} = createMembershipActions({
		activeOrgId,
		cancelInvitation,
		invitationToCancel,
		inviteMember,
		leaveOrganization,
		memberToRemove,
		removeMember,
		setInvitationToCancel,
		setIsLeaveOpen,
		setMemberToRemove,
		updateMemberRole,
	});

	if (isLoading && !fullOrg) {
		return (
			<div className="flex h-64 items-center justify-center">
				<Loader2 className="text-primary h-8 w-8 animate-spin" />
			</div>
		);
	}

	return (
		<SettingsPage
			action={
				canManageMembers ? (
					<Button
						className="gap-2 shadow-xs"
						onClick={() => setIsInviteOpen(true)}
						size="sm"
						variant="primary"
					>
						<UserPlus className="h-4 w-4" />
						{t("inviteButton")}
					</Button>
				) : null
			}
			description={t("description")}
			title={t("title")}
		>
			<WorkspaceMembersSection
				assignableRoles={assignableRoles}
				canManageMembers={canManageMembers}
				currentUserId={session?.user.id}
				handleRoleChange={handleRoleChange}
				invitations={invitations}
				isOwner={isOwner}
				locale={locale}
				members={members}
				roleNameBySlug={roleNameBySlug}
				setInvitationToCancel={setInvitationToCancel}
				setIsInviteOpen={setIsInviteOpen}
				setIsLeaveOpen={setIsLeaveOpen}
				setMemberToRemove={setMemberToRemove}
				t={t}
			/>

			<MembershipDialogs
				assignableRoles={assignableRoles}
				defaultRoleSlug={defaultRoleSlug}
				handleConfirmCancelInvite={handleConfirmCancelInvite}
				handleConfirmLeave={handleConfirmLeave}
				handleConfirmRemove={handleConfirmRemove}
				handleInvite={handleInvite}
				invitationToCancel={invitationToCancel}
				isInviteOpen={isInviteOpen}
				isLeaveOpen={isLeaveOpen}
				isOwner={isOwner}
				isSubmitting={isSubmitting}
				memberToRemove={memberToRemove}
				setInvitationToCancel={setInvitationToCancel}
				setIsInviteOpen={setIsInviteOpen}
				setIsLeaveOpen={setIsLeaveOpen}
				setMemberToRemove={setMemberToRemove}
				t={t}
				tCommon={tCommon}
			/>
		</SettingsPage>
	);
}
