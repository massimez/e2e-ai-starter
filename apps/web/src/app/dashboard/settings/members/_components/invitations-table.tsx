"use client";

import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { Clock, Mail } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { RoleBadge } from "@/components/role-badge";
import type { OrganizationInvitation } from "@/lib/organization-hooks";

interface InvitationsTableProps {
	canManageMembers: boolean;
	invitations: OrganizationInvitation[];
	onRevoke: (invitation: OrganizationInvitation) => void;
	roleNameBySlug?: ReadonlyMap<string, string>;
}

function getLocalizedRoleLabel(
	slug: string,
	tRoles: ReturnType<typeof useTranslations<"WorkspaceSettings.common.roles">>,
	fallback?: string
): string | undefined {
	switch (slug) {
		case "owner":
			return tRoles("owner");
		case "admin":
			return tRoles("admin");
		case "member":
			return tRoles("member");
		case "viewer":
			return tRoles("viewer");
		default:
			return fallback;
	}
}

function formatLocalizedUtcDate(
	format: ReturnType<typeof useFormatter>,
	value: string | Date,
	unknownLabel: string
): string {
	const parsed = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(parsed.getTime())) {
		return unknownLabel;
	}
	return format.dateTime(parsed, {
		dateStyle: "medium",
		timeZone: "UTC",
	});
}

export function InvitationsTable({
	canManageMembers,
	invitations,
	onRevoke,
	roleNameBySlug,
}: InvitationsTableProps) {
	const t = useTranslations("WorkspaceSettings.members.invitationsTable");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const tRoles = useTranslations("WorkspaceSettings.common.roles");
	const format = useFormatter();

	return (
		<div className="border-border/60 overflow-hidden rounded-2xl border">
			<Table>
				<TableHeader>
					<TableRow className="bg-muted/20">
						<TableHead className="px-6">{t("recipientEmail")}</TableHead>
						<TableHead>{t("assignedRole")}</TableHead>
						<TableHead>{t("status")}</TableHead>
						<TableHead className="hidden md:table-cell">
							{t("expiration")}
						</TableHead>
						<TableHead className="text-end">{t("action")}</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{invitations.length === 0 ? (
						<TableRow>
							<TableCell
								className="text-muted-foreground h-28 text-center"
								colSpan={5}
							>
								<div className="flex flex-col items-center justify-center gap-2">
									<Mail className="text-muted-foreground/40 h-6 w-6" />
									<span>{t("empty")}</span>
								</div>
							</TableCell>
						</TableRow>
					) : (
						invitations.map((invite) => (
							<TableRow className="hover:bg-muted/30" key={invite.id}>
								<TableCell className="text-foreground px-6 py-4 text-sm font-medium">
									<bdi dir="ltr">{invite.email}</bdi>
								</TableCell>
								<TableCell>
									<RoleBadge
										label={getLocalizedRoleLabel(
											invite.role,
											tRoles,
											roleNameBySlug?.get(invite.role)
										)}
										role={invite.role}
									/>
								</TableCell>
								<TableCell>
									<Badge
										className="gap-1 border-blue-500/20 bg-blue-500/10 text-xs font-medium text-blue-600 dark:text-blue-400"
										variant="outline"
									>
										<Clock className="h-3 w-3" />
										{t("pendingAccept")}
									</Badge>
								</TableCell>
								<TableCell className="text-muted-foreground hidden font-mono text-xs md:table-cell">
									{formatLocalizedUtcDate(
										format,
										invite.expiresAt,
										tCommon("unknownDate")
									)}
								</TableCell>
								<TableCell className="text-end">
									{canManageMembers ? (
										<Button
											className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive h-8 text-xs"
											onClick={() => onRevoke(invite)}
											size="sm"
											variant="ghost"
										>
											{t("revoke")}
										</Button>
									) : null}
								</TableCell>
							</TableRow>
						))
					)}
				</TableBody>
			</Table>
		</div>
	);
}
