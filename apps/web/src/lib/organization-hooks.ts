"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	isOrgAdminRole,
	parseMemberRoles,
} from "@workspace/shared/permissions";
import {
	client,
	type InferResponseType,
	orgHeadersInit,
	parseApiResponse,
} from "@workspace/web-core/api-client";
import { toast } from "sonner";
import { authClient } from "./auth-client";
import {
	organizationKeys,
	unwrapAuthResult,
	useMyOrganizationPermissions,
} from "./organization-role-hooks";

export {
	organizationKeys,
	useCreateOrganizationRole,
	useDeleteOrganizationRole,
	useOrganizationRoles,
	useUpdateOrganizationRole,
} from "./organization-role-hooks";

export interface OrganizationMember {
	createdAt: string | Date;
	id: string;
	role: string;
	user: {
		email: string;
		id: string;
		image?: string | null;
		name: string;
	};
	userId: string;
}

export interface OrganizationInvitation {
	createdAt?: string | Date;
	email: string;
	expiresAt: string | Date;
	id: string;
	inviterId?: string;
	role: string;
	status: string;
}

interface FullOrganization {
	createdAt: string | Date;
	id: string;
	invitations: OrganizationInvitation[];
	logo?: string | null;
	members: OrganizationMember[];
	metadata?: Record<string, unknown> | null;
	name: string;
	slug: string;
}

export type WorkspaceWallet = InferResponseType<
	typeof client.api.organizations.current.wallet.$get,
	200
>["data"];

export type WorkspaceAiUsage = InferResponseType<
	(typeof client.api.organizations.current)["ai-usage"]["$get"],
	200
>["data"];

export function useWorkspaceWallet({
	activeOrgId,
	enabled = true,
	userId,
}: {
	activeOrgId: string | undefined;
	enabled?: boolean;
	userId: string | undefined;
}) {
	return useQuery<WorkspaceWallet>({
		enabled: Boolean(activeOrgId && userId && enabled),
		queryFn: async () =>
			parseApiResponse<WorkspaceWallet>(
				await client.api.organizations.current.wallet.$get(
					{},
					orgHeadersInit(activeOrgId)
				)
			),
		queryKey: organizationKeys.wallet(activeOrgId ?? "none", userId),
	});
}

export function useWorkspaceAiUsage({
	activeOrgId,
	days = 30,
	enabled = true,
}: {
	activeOrgId: string | undefined;
	days?: number;
	enabled?: boolean;
}) {
	return useQuery<WorkspaceAiUsage>({
		enabled: Boolean(activeOrgId && enabled),
		queryFn: async () =>
			parseApiResponse<WorkspaceAiUsage>(
				await client.api.organizations.current["ai-usage"].$get(
					{ query: { days: String(days) } },
					orgHeadersInit(activeOrgId)
				)
			),
		queryKey: organizationKeys.aiUsage(activeOrgId ?? "none", days),
	});
}

export function useUpdateWalletLimits(activeOrgId: string | undefined) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: {
			lowBalanceThreshold?: number | null;
			monthlySpendLimit?: number | null;
		}) =>
			parseApiResponse<WorkspaceWallet["limits"]>(
				await client.api.organizations.current.wallet.limits.$patch(
					{ json: input },
					orgHeadersInit(activeOrgId)
				)
			),
		onSuccess: async () => {
			if (!activeOrgId) {
				return;
			}
			await Promise.all([
				queryClient.invalidateQueries({
					queryKey: [...organizationKeys.all, "wallet", activeOrgId],
				}),
				queryClient.invalidateQueries({
					queryKey: [...organizationKeys.all, "ai-usage", activeOrgId],
				}),
			]);
		},
	});
}

export function useCurrentOrganization() {
	const session = authClient.useSession();
	const activeOrg = authClient.useActiveOrganization();

	const activeOrgId = activeOrg.data?.id;

	const fullOrgQuery = useQuery<FullOrganization | null>({
		enabled: Boolean(activeOrgId),
		queryFn: async () => {
			if (!activeOrgId) {
				return null;
			}
			const res = await authClient.organization.getFullOrganization({
				query: { organizationId: activeOrgId },
			});
			if (res.error) {
				throw new Error(
					res.error.message || "Failed to load organization details"
				);
			}
			return res.data ? (res.data as unknown as FullOrganization) : null;
		},
		queryKey: organizationKeys.detail(activeOrgId ?? "none"),
		staleTime: 30_000,
	});

	const fullOrg = fullOrgQuery.data ?? null;
	const currentUserId = session.data?.user.id;
	const currentMember = fullOrg?.members.find(
		(m) => m.userId === currentUserId
	);
	const currentUserRole: string | null = currentMember?.role ?? null;
	const memberRoles = parseMemberRoles(currentUserRole);

	const myPermissionsQuery = useMyOrganizationPermissions(
		activeOrgId,
		currentUserRole
	);
	const effectivePermissions = myPermissionsQuery.data ?? null;

	const isOwner =
		memberRoles.includes("owner") || Boolean(effectivePermissions?.isOwner);
	const isAdmin = isOrgAdminRole(currentUserRole);

	const hasPermission = (permission: string): boolean => {
		if (isOwner) {
			return true;
		}
		return effectivePermissions?.permissions.includes(permission) ?? false;
	};

	const canManageMembers = effectivePermissions
		? hasPermission("member:invite") ||
			hasPermission("member:remove") ||
			hasPermission("member:delete")
		: isAdmin;
	const canManageSettings = effectivePermissions
		? hasPermission("organization:update") || hasPermission("setting:update")
		: isAdmin;
	const canDeleteWorkspace = isOwner || hasPermission("organization:delete");
	const canManageRoles =
		isOwner || hasPermission("ac:create") || hasPermission("ac:update");

	return {
		activeOrg: activeOrg.data,
		activeOrgId,
		canDeleteWorkspace,
		canManageMembers,
		canManageRoles,
		canManageSettings,
		currentUserRole,
		fullOrg,
		hasPermission,
		isLoading:
			activeOrg.isPending || (Boolean(activeOrgId) && fullOrgQuery.isPending),
		isOwner,
		isPermissionsPending: Boolean(activeOrgId) && myPermissionsQuery.isPending,
		session: session.data,
	};
}

export interface OrganizationMutationMessages {
	cancelInvitationError?: string;
	cancelInvitationSuccess?: string;
	createOrgError?: string;
	createOrgSuccess?: string;
	deleteOrgError?: string;
	deleteOrgSuccess?: string;
	inviteMemberError?: string;
	inviteMemberResent?: (email: string) => string;
	inviteMemberSent?: (email: string) => string;
	leaveOrgError?: string;
	leaveOrgSuccess?: string;
	removeMemberError?: string;
	removeMemberSuccess?: string;
	setActiveOrgError?: string;
	transferOwnershipError?: string;
	transferOwnershipSuccess?: string;
	updateMemberRoleError?: string;
	updateMemberRoleSuccess?: string;
	updateOrgError?: string;
	updateOrgSuccess?: string;
}

interface OrganizationMutationsOptions {
	messages?: OrganizationMutationMessages;
	onSuccessNavigate?: (path: string) => void;
	showToasts?: boolean;
}

export async function syncOrganizationClientState(
	queryClient: ReturnType<typeof useQueryClient>
) {
	authClient.$store.notify("$listOrg");
	authClient.$store.notify("$activeOrgSignal");
	authClient.$store.notify("$sessionSignal");
	await queryClient.invalidateQueries({ queryKey: organizationKeys.all });
}

function useOrgMutation<TData, TVariables>(params: {
	errorFallback: string;
	mutationFn: (variables: TVariables) => Promise<TData>;
	onAfterSuccess?: (data: TData, variables: TVariables) => void;
	showToasts: boolean;
	successMessage?: (data: TData, variables: TVariables) => string;
}) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: params.mutationFn,
		onError: (error) => {
			if (params.showToasts) {
				toast.error(
					error instanceof Error ? error.message : params.errorFallback
				);
			}
		},
		onSuccess: async (data, variables) => {
			await syncOrganizationClientState(queryClient);
			if (params.showToasts && params.successMessage) {
				toast.success(params.successMessage(data, variables));
			}
			params.onAfterSuccess?.(data, variables);
		},
	});
}

export function useCreateOrgMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const createOrgError =
		messages?.createOrgError ?? "Failed to create organization";
	return useOrgMutation({
		errorFallback: createOrgError,
		mutationFn: async ({ name, slug }: { name: string; slug: string }) => {
			const res = await authClient.organization.create({
				keepCurrentActiveOrganization: false,
				name,
				slug,
			});
			return unwrapAuthResult(res, createOrgError);
		},
		showToasts,
		successMessage: () =>
			messages?.createOrgSuccess ?? "Organization created successfully",
	});
}

export function useSetActiveOrgMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const setActiveOrgError =
		messages?.setActiveOrgError ?? "Failed to switch organization";
	return useOrgMutation({
		errorFallback: setActiveOrgError,
		mutationFn: async ({
			organizationId,
		}: {
			organizationId: string | null;
		}) => {
			const res = await authClient.organization.setActive({
				organizationId,
			});
			return unwrapAuthResult(res, setActiveOrgError);
		},
		showToasts,
	});
}

export function useUpdateOrgMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const updateOrgError =
		messages?.updateOrgError ?? "Failed to update organization";
	return useOrgMutation({
		errorFallback: updateOrgError,
		mutationFn: async ({
			logo,
			metadata,
			name,
			organizationId,
			slug,
		}: {
			logo?: string | null;
			metadata?: Record<string, unknown>;
			name?: string;
			organizationId: string;
			slug?: string;
		}) => {
			const payloadData: {
				logo?: string | null;
				metadata?: Record<string, unknown>;
				name?: string;
				slug?: string;
			} = {};

			if (name !== undefined) {
				payloadData.name = name;
			}
			if (slug !== undefined) {
				payloadData.slug = slug;
			}
			if (metadata !== undefined) {
				payloadData.metadata = metadata;
			}
			if (logo !== undefined) {
				payloadData.logo = logo;
			}

			const response = await client.api.organizations.current.$patch(
				{ json: payloadData },
				orgHeadersInit(organizationId)
			);
			return await parseApiResponse<{
				id: string;
				logo: string | null;
				metadata: string | null;
				name: string;
				slug: string | null;
			}>(response);
		},
		showToasts,
		successMessage: () =>
			messages?.updateOrgSuccess ?? "Organization updated successfully",
	});
}

export function useInviteMemberMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const inviteMemberError =
		messages?.inviteMemberError ?? "Failed to invite member";
	return useOrgMutation({
		errorFallback: inviteMemberError,
		mutationFn: async ({
			email,
			organizationId,
			resend,
			role,
		}: {
			email: string;
			organizationId: string;
			resend?: boolean;
			role: string;
		}) => {
			const res = await authClient.organization.inviteMember({
				email,
				organizationId,
				resend,
				role: role as never,
			});
			return unwrapAuthResult(res, inviteMemberError);
		},
		showToasts,
		successMessage: (_data, variables) =>
			variables.resend
				? (messages?.inviteMemberResent?.(variables.email) ??
					`Invitation resent to ${variables.email}`)
				: (messages?.inviteMemberSent?.(variables.email) ??
					`Invitation sent to ${variables.email}`),
	});
}

export function useCancelInvitationMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const cancelInvitationError =
		messages?.cancelInvitationError ?? "Failed to cancel invitation";
	return useOrgMutation({
		errorFallback: cancelInvitationError,
		mutationFn: async ({
			invitationId,
		}: {
			invitationId: string;
			organizationId?: string;
		}) => {
			const res = await authClient.organization.cancelInvitation({
				invitationId,
			});
			return unwrapAuthResult(res, cancelInvitationError);
		},
		showToasts,
		successMessage: () =>
			messages?.cancelInvitationSuccess ?? "Invitation canceled",
	});
}

export function useUpdateMemberRoleMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const updateMemberRoleError =
		messages?.updateMemberRoleError ?? "Failed to update member role";
	return useOrgMutation({
		errorFallback: updateMemberRoleError,
		mutationFn: async ({
			memberId,
			organizationId,
			role,
		}: {
			memberId: string;
			organizationId: string;
			role: string;
		}) => {
			const res = await authClient.organization.updateMemberRole({
				memberId,
				organizationId,
				role: role as never,
			});
			return unwrapAuthResult(res, updateMemberRoleError);
		},
		showToasts,
		successMessage: () =>
			messages?.updateMemberRoleSuccess ?? "Member role updated",
	});
}

export function useRemoveMemberMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const removeMemberError =
		messages?.removeMemberError ?? "Failed to remove member";
	return useOrgMutation({
		errorFallback: removeMemberError,
		mutationFn: async ({
			memberId,
			organizationId,
		}: {
			memberId: string;
			organizationId: string;
		}) => {
			const response = await client.api.organizations.members[
				":memberId"
			].$delete({ param: { memberId } }, orgHeadersInit(organizationId));
			return await parseApiResponse<{
				member: {
					id: string;
					organizationId: string;
					role: string;
					userId: string;
				};
			}>(response);
		},
		showToasts,
		successMessage: () =>
			messages?.removeMemberSuccess ?? "Member removed from organization",
	});
}

export function useTransferOwnershipMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const transferOwnershipError =
		messages?.transferOwnershipError ?? "Failed to transfer ownership";
	return useOrgMutation({
		errorFallback: transferOwnershipError,
		mutationFn: async ({
			newOwnerUserId,
			organizationId,
		}: {
			newOwnerUserId: string;
			organizationId: string;
		}) => {
			const response = await client.api.organizations[
				"transfer-ownership"
			].$post({ json: { newOwnerUserId } }, orgHeadersInit(organizationId));
			return await parseApiResponse<{
				newOwnerUserId: string;
				organizationId: string;
				previousOwnerUserId: string;
			}>(response);
		},
		showToasts,
		successMessage: () =>
			messages?.transferOwnershipSuccess ??
			"Organization ownership transferred",
	});
}

export function useLeaveOrganizationMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const leaveOrgError =
		messages?.leaveOrgError ?? "Failed to leave organization";
	return useOrgMutation({
		errorFallback: leaveOrgError,
		mutationFn: async ({ organizationId }: { organizationId: string }) => {
			const res = await authClient.organization.leave({
				organizationId,
			});
			return unwrapAuthResult(res, leaveOrgError);
		},
		onAfterSuccess: () => {
			options.onSuccessNavigate?.("/dashboard");
		},
		showToasts,
		successMessage: () =>
			messages?.leaveOrgSuccess ?? "You have left the organization",
	});
}

export function useDeleteOrganizationMutation(
	options: OrganizationMutationsOptions = {}
) {
	const { messages, showToasts = true } = options;
	const deleteOrgError =
		messages?.deleteOrgError ?? "Failed to delete organization";
	return useOrgMutation({
		errorFallback: deleteOrgError,
		mutationFn: async ({ organizationId }: { organizationId: string }) => {
			const res = await authClient.organization.delete({
				organizationId,
			});
			return unwrapAuthResult(res, deleteOrgError);
		},
		onAfterSuccess: () => {
			options.onSuccessNavigate?.("/dashboard");
		},
		showToasts,
		successMessage: () =>
			messages?.deleteOrgSuccess ?? "Organization permanently deleted",
	});
}

export function useOrganizationMutations(
	options: OrganizationMutationsOptions = {}
) {
	const createOrgMutation = useCreateOrgMutation(options);

	const setActiveOrgMutation = useSetActiveOrgMutation(options);

	const updateOrgMutation = useUpdateOrgMutation(options);

	const inviteMemberMutation = useInviteMemberMutation(options);

	const cancelInvitationMutation = useCancelInvitationMutation(options);

	const updateMemberRoleMutation = useUpdateMemberRoleMutation(options);

	const removeMemberMutation = useRemoveMemberMutation(options);

	const transferOwnershipMutation = useTransferOwnershipMutation(options);

	const leaveOrganizationMutation = useLeaveOrganizationMutation(options);

	const deleteOrganizationMutation = useDeleteOrganizationMutation(options);

	const isSubmitting =
		createOrgMutation.isPending ||
		setActiveOrgMutation.isPending ||
		updateOrgMutation.isPending ||
		inviteMemberMutation.isPending ||
		cancelInvitationMutation.isPending ||
		updateMemberRoleMutation.isPending ||
		removeMemberMutation.isPending ||
		transferOwnershipMutation.isPending ||
		leaveOrganizationMutation.isPending ||
		deleteOrganizationMutation.isPending;

	return {
		cancelInvitation: cancelInvitationMutation.mutateAsync,
		createOrganization: createOrgMutation.mutateAsync,
		deleteOrganization: deleteOrganizationMutation.mutateAsync,
		inviteMember: inviteMemberMutation.mutateAsync,
		isCancelingInvitation: cancelInvitationMutation.isPending,
		isCreatingOrganization: createOrgMutation.isPending,
		isDeletingOrganization: deleteOrganizationMutation.isPending,
		isInvitingMember: inviteMemberMutation.isPending,
		isLeavingOrganization: leaveOrganizationMutation.isPending,
		isRemovingMember: removeMemberMutation.isPending,
		isSettingActiveOrganization: setActiveOrgMutation.isPending,
		isSubmitting,
		isTransferringOwnership: transferOwnershipMutation.isPending,
		isUpdatingMemberRole: updateMemberRoleMutation.isPending,
		isUpdatingOrganization: updateOrgMutation.isPending,
		leaveOrganization: leaveOrganizationMutation.mutateAsync,
		removeMember: removeMemberMutation.mutateAsync,
		setActiveOrganization: setActiveOrgMutation.mutateAsync,
		transferOwnership: transferOwnershipMutation.mutateAsync,
		updateMemberRole: updateMemberRoleMutation.mutateAsync,
		updateOrganization: updateOrgMutation.mutateAsync,
	};
}
