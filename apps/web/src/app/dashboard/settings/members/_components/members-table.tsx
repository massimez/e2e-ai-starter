"use client";

import type { OrganizationRoleSummary } from "@workspace/shared/permissions";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@workspace/ui/components/avatar";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { LogOut, Trash2, Users } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { RoleBadge } from "@/components/role-badge";
import { getLocaleDirection } from "@/i18n/locales";
import type { OrganizationMember } from "@/lib/organization-hooks";

interface MembersTableProps {
	assignableRoles: OrganizationRoleSummary[];
	canManageMembers: boolean;
	currentUserId?: string;
	isOwner: boolean;
	members: OrganizationMember[];
	onLeave: () => void;
	onRemove: (member: OrganizationMember) => void;
	onRoleChange: (memberId: string, role: string) => void;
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

function MemberRoleCell({
	assignableRoles,
	canEdit,
	memberId,
	onRoleChange,
	role,
	roleLabel,
}: {
	assignableRoles: OrganizationRoleSummary[];
	canEdit: boolean;
	memberId: string;
	onRoleChange: (id: string, role: string) => void;
	role: string;
	roleLabel?: string;
}) {
	const tRoles = useTranslations("WorkspaceSettings.common.roles");
	const locale = useLocale();

	if (role === "owner" || !canEdit) {
		return (
			<RoleBadge
				className="px-2.5 py-0.5"
				label={getLocalizedRoleLabel(role, tRoles, roleLabel)}
				role={role}
			/>
		);
	}

	return (
		<div className="w-40">
			<Select
				dir={getLocaleDirection(locale)}
				onValueChange={(val) => onRoleChange(memberId, val)}
				value={role}
			>
				<SelectTrigger className="h-8 text-xs font-medium">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{assignableRoles.length > 0 ? (
						assignableRoles.map((option) => (
							<SelectItem key={option.id} value={option.slug}>
								{getLocalizedRoleLabel(option.slug, tRoles, option.name)}
							</SelectItem>
						))
					) : (
						<>
							<SelectItem value="admin">{tRoles("admin")}</SelectItem>
							<SelectItem value="member">{tRoles("member")}</SelectItem>
							<SelectItem value="viewer">{tRoles("viewer")}</SelectItem>
						</>
					)}
				</SelectContent>
			</Select>
		</div>
	);
}

function MemberActionsCell({
	canRemove,
	isMe,
	isOwner,
	member,
	onLeave,
	onRemove,
}: {
	canRemove: boolean;
	isMe: boolean;
	isOwner: boolean;
	member: OrganizationMember;
	onLeave: () => void;
	onRemove: (member: OrganizationMember) => void;
}) {
	const t = useTranslations("WorkspaceSettings.members.membersTable");

	if (canRemove) {
		return (
			<Button
				className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive h-8 w-8 transition-colors"
				onClick={() => onRemove(member)}
				size="icon"
				variant="ghost"
			>
				<Trash2 className="h-4 w-4" />
				<span className="sr-only">{t("removeMember")}</span>
			</Button>
		);
	}

	if (isMe && !isOwner) {
		return (
			<Button
				className="text-destructive hover:bg-destructive/10 gap-1.5 text-xs"
				onClick={onLeave}
				size="sm"
				variant="ghost"
			>
				<LogOut className="h-3.5 w-3.5 rtl:rotate-180" />
				{t("leaveWorkspace")}
			</Button>
		);
	}

	return null;
}

export function MembersTable({
	assignableRoles,
	canManageMembers,
	currentUserId,
	isOwner,
	members,
	onLeave,
	onRemove,
	onRoleChange,
	roleNameBySlug,
}: MembersTableProps) {
	const t = useTranslations("WorkspaceSettings.members.membersTable");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const format = useFormatter();

	return (
		<div className="border-border/60 overflow-hidden rounded-2xl border">
			<Table>
				<TableHeader>
					<TableRow className="bg-muted/20">
						<TableHead className="px-6">{t("memberIdentity")}</TableHead>
						<TableHead>{t("assignedRole")}</TableHead>
						<TableHead className="hidden md:table-cell">
							{t("joinedDate")}
						</TableHead>
						<TableHead className="text-end">{t("actions")}</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{members.length === 0 ? (
						<TableRow>
							<TableCell
								className="text-muted-foreground h-28 text-center"
								colSpan={4}
							>
								<div className="flex flex-col items-center justify-center gap-2">
									<Users className="text-muted-foreground/40 h-6 w-6" />
									<span>{t("empty")}</span>
								</div>
							</TableCell>
						</TableRow>
					) : (
						members.map((member) => {
							const isMe = member.userId === currentUserId;
							const isMemberOwner = member.role === "owner";
							const canManageOther =
								canManageMembers && !isMemberOwner && !isMe;
							const canAssignRole = isOwner && !isMemberOwner && !isMe;

							return (
								<TableRow className="hover:bg-muted/30" key={member.id}>
									<TableCell className="px-6 py-4">
										<div className="flex items-center gap-3.5">
											<Avatar className="border-border/70 h-10 w-10 rounded-xl border shadow-2xs">
												{member.user.image ? (
													<AvatarImage
														alt={member.user.name}
														src={member.user.image}
													/>
												) : null}
												<AvatarFallback className="from-primary/20 via-primary/10 to-primary/5 text-primary rounded-xl bg-linear-to-br text-xs font-bold">
													{member.user.name.charAt(0).toUpperCase() || "U"}
												</AvatarFallback>
											</Avatar>
											<div className="min-w-0">
												<div className="flex items-center gap-2">
													<span className="text-foreground text-sm font-semibold">
														{member.user.name}
													</span>
													{isMe ? (
														<Badge
															className="border-primary/20 bg-primary/10 text-primary px-1.5 py-0 text-[10px]"
															variant="outline"
														>
															{t("you")}
														</Badge>
													) : null}
												</div>
												<div className="text-muted-foreground truncate text-xs">
													<bdi dir="ltr">{member.user.email}</bdi>
												</div>
											</div>
										</div>
									</TableCell>
									<TableCell>
										<MemberRoleCell
											assignableRoles={assignableRoles}
											canEdit={canAssignRole}
											memberId={member.id}
											onRoleChange={onRoleChange}
											role={member.role}
											roleLabel={roleNameBySlug?.get(member.role)}
										/>
									</TableCell>
									<TableCell className="text-muted-foreground hidden font-mono text-xs md:table-cell">
										{formatLocalizedUtcDate(
											format,
											member.createdAt,
											tCommon("unknownDate")
										)}
									</TableCell>
									<TableCell className="text-end">
										<MemberActionsCell
											canRemove={canManageOther}
											isMe={isMe}
											isOwner={isOwner}
											member={member}
											onLeave={onLeave}
											onRemove={onRemove}
										/>
									</TableCell>
								</TableRow>
							);
						})
					)}
				</TableBody>
			</Table>
		</div>
	);
}
