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
		<form className="space-y-4" onSubmit={save}>
			<div className="grid items-center gap-3 border-b py-4 @xl:grid-cols-[32%_1fr] @xl:gap-5">
				<p className="hidden text-sm font-medium @xl:block">
					{t("signInEmail")}
				</p>
				<div className="flex min-w-0 items-center gap-3 @max-xl:justify-center">
					<Avatar className="size-12">
						<AvatarImage alt="" src={user.image || undefined} />
						<AvatarFallback className="bg-violet-100 text-lg font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">
							{user.name.charAt(0).toUpperCase()}
						</AvatarFallback>
					</Avatar>
					<div className="min-w-0">
						<p className="text-muted-foreground text-xs @xl:hidden">
							{t("signInEmail")}
						</p>
						<p className="text-sm break-all">
							<bdi dir="ltr">{user.email}</bdi>
						</p>
					</div>
				</div>
			</div>
			<fieldset className="min-w-0 space-y-4" disabled={saving}>
				{fields.map(({ key, autoComplete }) => (
					<div
						className="grid items-center gap-1.5 @xl:grid-cols-[32%_1fr] @xl:gap-5"
						key={key}
					>
						<Label htmlFor={key}>{t(key)}</Label>
						<Input
							autoComplete={autoComplete}
							className="bg-card h-12 rounded-lg px-4 shadow-none focus-visible:border-violet-500 focus-visible:ring-violet-500/15 md:text-base"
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
			<div className="flex justify-end border-t pt-4">
				<Button
					className="@max-lg:w-full"
					disabled={!(changed && firstName) || saving}
					size="lg"
					type="submit"
				>
					{saving ? t("saving") : t("saveChanges")}
				</Button>
			</div>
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
	return content;
}
