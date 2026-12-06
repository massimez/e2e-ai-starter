"use client";

import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@workspace/ui/components/avatar";
import { Button } from "@workspace/ui/components/button";
import { ContentLoader } from "@workspace/ui/components/content-loader";
import { ErrorState } from "@workspace/ui/components/error-state";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
	SettingsSection,
	SettingsSectionContent,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { authClient, useSession } from "@/lib/auth-client";

const fields = [
	{ key: "firstName", autoComplete: "given-name" },
	{ key: "lastName", autoComplete: "family-name" },
] as const;

type ProfileEdits = Partial<Record<(typeof fields)[number]["key"], string>>;
type ProfileUser = typeof authClient.$Infer.Session.user;

function ProfileEditor({ user }: { user: ProfileUser }) {
	const t = useTranslations("AccountSettings.profile");
	const [edits, setEdits] = useState<ProfileEdits>({});
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const original = {
		firstName: user.firstName ?? "",
		lastName: user.lastName ?? "",
	};
	const firstName = (edits.firstName ?? original.firstName).trim();
	const lastName = (edits.lastName ?? original.lastName).trim();
	const name = [firstName, lastName].filter(Boolean).join(" ");
	const changed =
		firstName !== original.firstName || lastName !== original.lastName;
	async function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!(firstName && changed) || saving) {
			return;
		}
		setSaving(true);
		setError("");
		try {
			const { error: updateError } = await authClient.updateUser({
				firstName,
				lastName,
				name,
			});
			if (updateError) {
				throw new Error(updateError.message || t("saveError"));
			}
			toast.success(t("saved"));
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : t("saveErrorRetry"));
		} finally {
			setSaving(false);
		}
	}
	return (
		<form className="space-y-6" onSubmit={save}>
			<div className="flex items-center gap-4">
				<Avatar className="size-14">
					<AvatarImage alt="" src={user.image || undefined} />
					<AvatarFallback>{user.name.charAt(0).toUpperCase()}</AvatarFallback>
				</Avatar>
				<div className="min-w-0">
					<p className="text-sm font-medium">{t("signInEmail")}</p>
					<p className="text-muted-foreground text-sm break-all">
						<bdi dir="ltr">{user.email}</bdi>
					</p>
				</div>
			</div>
			<fieldset className="grid gap-5 sm:grid-cols-2" disabled={saving}>
				{fields.map(({ key, autoComplete }) => (
					<div className="space-y-2" key={key}>
						<Label htmlFor={key}>{t(key)}</Label>
						<Input
							autoComplete={autoComplete}
							id={key}
							name={key}
							onChange={(event) => {
								setEdits({ ...edits, [key]: event.target.value });
								setError("");
							}}
							required={key === "firstName"}
							value={edits[key] ?? original[key]}
						/>
					</div>
				))}
			</fieldset>
			{error.length > 0 && (
				<p className="text-destructive text-sm" role="alert">
					{error}
				</p>
			)}
			<Button disabled={!(changed && firstName) || saving} type="submit">
				{saving ? t("saving") : t("saveChanges")}
			</Button>
		</form>
	);
}

export function ProfileForm() {
	const t = useTranslations("AccountSettings.profile");
	const tCommon = useTranslations("AccountSettings.common");
	const { data, isPending, refetch } = useSession();
	let content: ReactNode;
	if (data?.user) {
		content = <ProfileEditor key={data.user.id} user={data.user} />;
	} else if (isPending) {
		content = <ContentLoader label={t("loading")} />;
	} else {
		content = (
			<ErrorState
				action={
					<Button
						onClick={() => void refetch()}
						type="button"
						variant="outline"
					>
						{tCommon("tryAgain")}
					</Button>
				}
				message={t("loadError")}
			/>
		);
	}
	return (
		<SettingsSection>
			<SettingsSectionHeader title={t("sectionTitle")} />
			<SettingsSectionContent>{content}</SettingsSectionContent>
		</SettingsSection>
	);
}
