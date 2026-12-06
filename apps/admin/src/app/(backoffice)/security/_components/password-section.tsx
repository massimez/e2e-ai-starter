"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
	SettingsSection,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { ACTIVE_SESSIONS_QUERY_KEY } from "@workspace/web-core/components/active-sessions-settings";
import { type FormEvent, type RefObject, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";

function validatePasswordUpdate(
	newPassword: string,
	confirmPassword: string
): { field: "confirm" | "new"; message: string } | null {
	if (newPassword.length < 8) {
		return {
			field: "new",
			message: "New password must be at least 8 characters.",
		};
	}
	if (newPassword !== confirmPassword) {
		return {
			field: "confirm",
			message: "New password and confirmation do not match.",
		};
	}
	return null;
}

function PasswordInputField({
	autoComplete,
	describedBy,
	id,
	inputRef,
	invalid,
	label,
	minLength,
	onChange,
	placeholder,
	value,
}: {
	autoComplete: string;
	describedBy?: string;
	id: string;
	inputRef?: RefObject<HTMLInputElement | null>;
	invalid?: boolean;
	label: string;
	minLength?: number;
	onChange: (value: string) => void;
	placeholder?: string;
	value: string;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				aria-describedby={describedBy}
				aria-invalid={invalid || undefined}
				autoComplete={autoComplete}
				id={id}
				minLength={minLength}
				onChange={(event) => onChange(event.target.value)}
				placeholder={placeholder}
				ref={inputRef}
				required
				type="password"
				value={value}
			/>
		</div>
	);
}

export function PasswordSection() {
	const queryClient = useQueryClient();
	const [currentPassword, setCurrentPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [errorField, setErrorField] = useState<"confirm" | "new" | null>(null);

	const newInputRef = useRef<HTMLInputElement>(null);
	const confirmInputRef = useRef<HTMLInputElement>(null);
	const currentId = useId();
	const newId = useId();
	const confirmId = useId();
	const revokeId = useId();
	const errorId = useId();

	const clearError = () => {
		if (formError) {
			setFormError(null);
			setErrorField(null);
		}
	};

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const validation = validatePasswordUpdate(newPassword, confirmPassword);
		if (validation) {
			setFormError(validation.message);
			setErrorField(validation.field);
			(validation.field === "new"
				? newInputRef
				: confirmInputRef
			).current?.focus();
			return;
		}
		setFormError(null);
		setErrorField(null);
		setIsSubmitting(true);
		try {
			const result = await authClient.changePassword({
				currentPassword,
				newPassword,
				revokeOtherSessions,
			});
			if (result.error) {
				const message = result.error.message || "Failed to update password.";
				setFormError(message);
				toast.error(message);
				return;
			}
			setCurrentPassword("");
			setNewPassword("");
			setConfirmPassword("");
			if (revokeOtherSessions) {
				await queryClient.invalidateQueries({
					queryKey: [ACTIVE_SESSIONS_QUERY_KEY],
				});
			}
			toast.success("Password updated.");
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Failed to update password.";
			setFormError(message);
			toast.error(message);
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<SettingsSection>
			<SettingsSectionHeader
				description="Update your platform administrator password and optionally sign out other devices."
				title="Password"
			/>
			<form
				className="max-w-md space-y-4 p-5"
				noValidate
				onSubmit={handleSubmit}
			>
				<PasswordInputField
					autoComplete="current-password"
					id={currentId}
					label="Current password"
					onChange={(value) => {
						setCurrentPassword(value);
						clearError();
					}}
					value={currentPassword}
				/>
				<PasswordInputField
					autoComplete="new-password"
					describedBy={errorField === "new" ? errorId : undefined}
					id={newId}
					inputRef={newInputRef}
					invalid={errorField === "new"}
					label="New password"
					minLength={8}
					onChange={(value) => {
						setNewPassword(value);
						clearError();
					}}
					placeholder="At least 8 characters"
					value={newPassword}
				/>
				<PasswordInputField
					autoComplete="new-password"
					describedBy={errorField === "confirm" ? errorId : undefined}
					id={confirmId}
					inputRef={confirmInputRef}
					invalid={errorField === "confirm"}
					label="Confirm new password"
					minLength={8}
					onChange={(value) => {
						setConfirmPassword(value);
						clearError();
					}}
					value={confirmPassword}
				/>
				{formError ? (
					<p className="text-destructive text-sm" id={errorId} role="alert">
						{formError}
					</p>
				) : null}
				<div className="flex items-center gap-2">
					<Checkbox
						checked={revokeOtherSessions}
						id={revokeId}
						onCheckedChange={(checked) =>
							setRevokeOtherSessions(checked === true)
						}
					/>
					<Label className="text-xs font-normal" htmlFor={revokeId}>
						Sign out all other active sessions
					</Label>
				</div>
				<Button
					disabled={
						isSubmitting || !currentPassword || !newPassword || !confirmPassword
					}
					size="sm"
					type="submit"
				>
					{isSubmitting ? "Updating..." : "Update Password"}
				</Button>
			</form>
		</SettingsSection>
	);
}
