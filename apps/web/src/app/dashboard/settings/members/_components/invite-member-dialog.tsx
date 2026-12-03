"use client";

import type { OrganizationRoleSummary } from "@workspace/shared/permissions";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { getLocaleDirection } from "@/i18n/locales";

function getLocalizedRoleLabel(
	slug: string,
	fallback: string,
	tRoles: ReturnType<typeof useTranslations<"WorkspaceSettings.common.roles">>
): string {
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

interface InviteMemberDialogProps {
	assignableRoles: OrganizationRoleSummary[];
	canAssignAdmin?: boolean;
	defaultRoleSlug: string;
	isSubmitting: boolean;
	onInvite: (input: { email: string; role: string }) => Promise<void>;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}

export function InviteMemberDialog({
	assignableRoles,
	canAssignAdmin = false,
	defaultRoleSlug,
	isSubmitting,
	onInvite,
	onOpenChange,
	open,
}: InviteMemberDialogProps) {
	const t = useTranslations("WorkspaceSettings.members.inviteDialog");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const tRoles = useTranslations("WorkspaceSettings.common.roles");
	const locale = useLocale();
	const emailId = useId();
	const roleId = useId();
	const [email, setEmail] = useState("");
	const [role, setRole] = useState<string>(defaultRoleSlug);

	useEffect(() => {
		if (open) {
			setRole(defaultRoleSlug);
		}
	}, [defaultRoleSlug, open]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		const trimmed = email.trim();
		if (!trimmed) {
			return;
		}
		try {
			await onInvite({ email: trimmed, role });
			onOpenChange(false);
			setEmail("");
			setRole(defaultRoleSlug);
		} catch {
			// Toast handled in mutation
		}
	};

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md" closeLabel={tCommon("close")}>
				<DialogHeader>
					<DialogTitle className="text-lg font-bold">{t("title")}</DialogTitle>
					<DialogDescription className="text-xs leading-relaxed">
						{t("description")}
					</DialogDescription>
				</DialogHeader>

				<form className="space-y-4 py-2" onSubmit={handleSubmit}>
					<div className="space-y-1.5">
						<Label className="text-xs font-medium" htmlFor={emailId}>
							{t("emailLabel")}
						</Label>
						<Input
							autoFocus
							dir="ltr"
							id={emailId}
							onChange={(e) => setEmail(e.target.value)}
							placeholder={t("emailPlaceholder")}
							required
							type="email"
							value={email}
						/>
					</div>

					<div className="space-y-1.5">
						<Label className="text-xs font-medium" htmlFor={roleId}>
							{t("roleLabel")}
						</Label>
						<Select
							dir={getLocaleDirection(locale)}
							onValueChange={setRole}
							value={role}
						>
							<SelectTrigger id={roleId}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{assignableRoles.length > 0 ? (
									assignableRoles.map((option) => {
										const roleLabel = getLocalizedRoleLabel(
											option.slug,
											option.name,
											tRoles
										);
										const label = option.isDefault
											? t("roleDefault", { role: roleLabel })
											: roleLabel;
										return (
											<SelectItem key={option.id} value={option.slug}>
												{label}
											</SelectItem>
										);
									})
								) : (
									<>
										{canAssignAdmin ? (
											<SelectItem value="admin">{tRoles("admin")}</SelectItem>
										) : null}
										<SelectItem value="member">{tRoles("member")}</SelectItem>
										<SelectItem value="viewer">{tRoles("viewer")}</SelectItem>
									</>
								)}
							</SelectContent>
						</Select>
					</div>

					<DialogFooter className="pt-2">
						<Button
							onClick={() => onOpenChange(false)}
							size="sm"
							type="button"
							variant="ghost"
						>
							{tCommon("cancel")}
						</Button>
						<Button
							disabled={isSubmitting}
							size="sm"
							type="submit"
							variant="primary"
						>
							{isSubmitting ? (
								<>
									<Loader2 className="me-2 h-4 w-4 animate-spin" />
									{t("sending")}
								</>
							) : (
								t("submit")
							)}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
