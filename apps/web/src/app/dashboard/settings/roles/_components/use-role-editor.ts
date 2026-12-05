"use client";

import {
	ORGANIZATION_PERMISSION_GROUPS,
	type OrganizationRoleSummary,
} from "@workspace/shared/permissions";
import { sanitizeSlug } from "@workspace/ui/lib/utils";
import type { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
	useCreateOrganizationRole,
	useDeleteOrganizationRole,
	useUpdateOrganizationRole,
} from "@/lib/organization-hooks";

const RESOURCE_SEPARATOR_REGEX = /[-_]+/gu;
const LEADING_WORD_CHAR_REGEX = /^\w/u;

type ResourceTranslations = ReturnType<
	typeof useTranslations<"WorkspaceSettings.roles.permissions.resources">
>;

interface RoleEditorMutations {
	createRoleMutation: ReturnType<typeof useCreateOrganizationRole>;
	deleteRoleMutation: ReturnType<typeof useDeleteOrganizationRole>;
	updateRoleMutation: ReturnType<typeof useUpdateOrganizationRole>;
}

function formatResourceLabel(resource: string): string {
	return resource
		.replace(RESOURCE_SEPARATOR_REGEX, " ")
		.replace(LEADING_WORD_CHAR_REGEX, (char) => char.toUpperCase());
}

function samePermissions(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) {
		return false;
	}
	const setA = new Set(a);
	return b.every((item) => setA.has(item));
}

export function getLocalizedResourceLabel(
	resource: string,
	tResources: ResourceTranslations
): string {
	switch (resource) {
		case "ac":
			return tResources("ac");
		case "ai":
			return tResources("ai");
		case "billing":
			return tResources("billing");
		case "invitation":
			return tResources("invitation");
		case "member":
			return tResources("member");
		case "notification":
			return tResources("notification");
		case "organization":
			return tResources("organization");
		case "setting":
			return tResources("setting");
		case "storage":
			return tResources("storage");
		case "team":
			return tResources("team");
		default:
			return formatResourceLabel(resource);
	}
}

function filterPermissionGroups(
	filter: string,
	tResources: ResourceTranslations
) {
	const term = filter.trim().toLowerCase();
	if (!term) {
		return ORGANIZATION_PERMISSION_GROUPS;
	}
	return ORGANIZATION_PERMISSION_GROUPS.filter((group) => {
		const localizedLabel = getLocalizedResourceLabel(
			group.resource,
			tResources
		).toLowerCase();
		return (
			group.resource.toLowerCase().includes(term) ||
			localizedLabel.includes(term) ||
			group.permissions.some((item) => item.key.toLowerCase().includes(term))
		);
	});
}

function togglePermissionsList(
	current: readonly string[],
	keys: readonly string[],
	checked: boolean
): string[] {
	const next = new Set(current);
	for (const key of keys) {
		if (checked) {
			next.add(key);
		} else {
			next.delete(key);
		}
	}
	return Array.from(next);
}

interface RoleEditorActionsInput extends RoleEditorMutations {
	isCreating: boolean;
	permissions: string[];
	roles: OrganizationRoleSummary[];
	selectedRole: OrganizationRoleSummary | null;
	setDeleteDialogOpen: (open: boolean) => void;
	setIsCreating: (creating: boolean) => void;
	setPermissions: React.Dispatch<React.SetStateAction<string[]>>;
	setSelectedRoleId: (id: string | null) => void;
	setSlug: (slug: string) => void;
	slug: string;
}

function createRoleEditorActions(input: RoleEditorActionsInput) {
	const handleTogglePermissions = (keys: string[], checked: boolean) => {
		input.setPermissions((current) =>
			togglePermissionsList(current, keys, checked)
		);
	};

	const handleStartCreate = (seed?: OrganizationRoleSummary) => {
		input.setIsCreating(true);
		input.setSlug(seed ? sanitizeSlug(`${seed.slug}-custom`).slice(0, 64) : "");
		input.setPermissions(seed ? [...seed.permissions] : []);
	};

	const handleSelectRole = (role: OrganizationRoleSummary | null) => {
		input.setIsCreating(false);
		input.setSelectedRoleId(role?.id ?? null);
		input.setSlug(role?.slug ?? "");
		input.setPermissions([...(role?.permissions ?? [])]);
	};

	const handleSave = async (event: React.FormEvent) => {
		event.preventDefault();
		const cleanSlug = sanitizeSlug(input.slug).slice(0, 64);
		if (cleanSlug.length < 2) {
			return;
		}
		try {
			if (input.isCreating) {
				const created = await input.createRoleMutation.mutateAsync({
					permissions: input.permissions,
					slug: cleanSlug,
				});
				input.setIsCreating(false);
				if (created.id) {
					input.setSelectedRoleId(created.id);
				}
				return;
			}
			if (input.selectedRole && !input.selectedRole.isSystem) {
				await input.updateRoleMutation.mutateAsync({
					id: input.selectedRole.id,
					permissions: input.permissions,
					slug: cleanSlug === input.selectedRole.slug ? undefined : cleanSlug,
				});
			}
		} catch {
			// Mutation onError already presents the localized error toast.
		}
	};

	const handleDelete = async () => {
		if (!input.selectedRole || input.selectedRole.isSystem) {
			return;
		}
		await input.deleteRoleMutation.mutateAsync({ id: input.selectedRole.id });
		input.setDeleteDialogOpen(false);
		input.setSelectedRoleId(input.roles[0]?.id ?? null);
	};

	return {
		handleCancelCreate: () => handleSelectRole(input.selectedRole),
		handleDelete,
		handleSave,
		handleSelectRole,
		handleStartCreate,
		handleTogglePermissions,
	};
}

interface WorkspaceRoleEditorParams extends RoleEditorMutations {
	activeOrgId: string | undefined;
	canManageRoles: boolean;
	roles: OrganizationRoleSummary[];
	tResources: ResourceTranslations;
}

function useRoleEditorState(
	activeOrgId: string | undefined,
	roles: OrganizationRoleSummary[]
) {
	const [isCreating, setIsCreating] = useState(false);
	const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
	const [slug, setSlug] = useState("");
	const [permissions, setPermissions] = useState<string[]>([]);
	const [filter, setFilter] = useState("");
	const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
	const previousOrgRef = useRef<string | undefined>(activeOrgId);
	const syncedRoleIdRef = useRef<string | null>(null);

	useEffect(() => {
		if (!activeOrgId) {
			return;
		}
		const previousOrgId = previousOrgRef.current;
		previousOrgRef.current = activeOrgId;
		if (previousOrgId && previousOrgId !== activeOrgId) {
			syncedRoleIdRef.current = null;
			setIsCreating(false);
			setSelectedRoleId(null);
			setSlug("");
			setPermissions([]);
			setFilter("");
			setDeleteDialogOpen(false);
		}
	}, [activeOrgId]);

	const selectedRole = useMemo(
		() => roles.find((role) => role.id === selectedRoleId) ?? roles[0] ?? null,
		[roles, selectedRoleId]
	);

	useEffect(() => {
		if (isCreating || !selectedRole) {
			return;
		}
		if (syncedRoleIdRef.current !== selectedRole.id) {
			syncedRoleIdRef.current = selectedRole.id;
			setSelectedRoleId(selectedRole.id);
			setSlug(selectedRole.slug);
			setPermissions([...selectedRole.permissions]);
		}
	}, [isCreating, selectedRole]);

	return {
		deleteDialogOpen,
		filter,
		isCreating,
		permissions,
		selectedRole,
		setDeleteDialogOpen,
		setFilter,
		setIsCreating,
		setPermissions,
		setSelectedRoleId,
		setSlug,
		slug,
	};
}

export function useWorkspaceRoleEditor(params: WorkspaceRoleEditorParams) {
	const state = useRoleEditorState(params.activeOrgId, params.roles);
	const filteredCatalog = useMemo(
		() => filterPermissionGroups(state.filter, params.tResources),
		[state.filter, params.tResources]
	);
	const selectedSet = useMemo(
		() => new Set(state.permissions),
		[state.permissions]
	);
	const isEditable =
		params.canManageRoles &&
		(state.isCreating || state.selectedRole?.isSystem === false);
	const isDirty =
		state.isCreating ||
		Boolean(
			state.selectedRole &&
				(state.slug !== state.selectedRole.slug ||
					!samePermissions(state.permissions, state.selectedRole.permissions))
		);
	const isSaving =
		params.createRoleMutation.isPending || params.updateRoleMutation.isPending;
	const actions = createRoleEditorActions({
		createRoleMutation: params.createRoleMutation,
		deleteRoleMutation: params.deleteRoleMutation,
		isCreating: state.isCreating,
		permissions: state.permissions,
		roles: params.roles,
		selectedRole: state.selectedRole,
		setDeleteDialogOpen: state.setDeleteDialogOpen,
		setIsCreating: state.setIsCreating,
		setPermissions: state.setPermissions,
		setSelectedRoleId: state.setSelectedRoleId,
		setSlug: state.setSlug,
		slug: state.slug,
		updateRoleMutation: params.updateRoleMutation,
	});

	return {
		...actions,
		deleteDialogOpen: state.deleteDialogOpen,
		filter: state.filter,
		filteredCatalog,
		isCreating: state.isCreating,
		isDirty,
		isEditable,
		isSaving,
		selectedRole: state.selectedRole,
		selectedSet,
		setDeleteDialogOpen: state.setDeleteDialogOpen,
		setFilter: state.setFilter,
		setSlug: state.setSlug,
		slug: state.slug,
	};
}
