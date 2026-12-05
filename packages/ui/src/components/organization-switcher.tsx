"use client";

import {
	Building2,
	Check,
	ChevronsUpDown,
	Loader2,
	PlusCircle,
	Sparkles,
} from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { sanitizeSlug } from "../lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar";
import { Button } from "./button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "./dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "./dropdown-menu";
import { Input } from "./input";
import { Label } from "./label";

export interface OrganizationItem {
	id: string;
	logo?: string | null;
	name: string;
	slug: string;
}

export interface OrganizationSwitcherLabels {
	cancel: string;
	close: string;
	createDialogDescription: string;
	createDialogTitle: string;
	createError: string;
	createNewWorkspace: string;
	createSubmit: string;
	createSuccess: string;
	creating: string;
	emptyWorkspaces: string;
	nameRequired: string;
	selectOrganizationAriaLabel: string;
	selectWorkspace: string;
	slugInvalid: string;
	switchError: string;
	workspaceNameLabel: string;
	workspaceNamePlaceholder: string;
	workspaceSlugLabel: string;
	workspaceSlugPlaceholder: string;
	workspacesHeading: string;
}

const DEFAULT_ORGANIZATION_SWITCHER_LABELS: OrganizationSwitcherLabels = {
	cancel: "Cancel",
	close: "Close",
	createDialogDescription:
		"Create a new multi-tenant workspace to collaborate with your team, manage files, and run AI workflows.",
	createDialogTitle: "Create Organization",
	createError: "Failed to create organization",
	createNewWorkspace: "Create New Workspace",
	createSubmit: "Create Workspace",
	createSuccess: "Organization created successfully",
	creating: "Creating...",
	emptyWorkspaces: "No workspaces yet",
	nameRequired: "Organization name is required",
	selectOrganizationAriaLabel: "Select organization",
	selectWorkspace: "Select Workspace",
	slugInvalid: "Please enter a valid organization slug",
	switchError: "Failed to switch organization",
	workspaceNameLabel: "Workspace Name",
	workspaceNamePlaceholder: "e.g. Acme Studio",
	workspaceSlugLabel: "Workspace Slug",
	workspaceSlugPlaceholder: "acme-studio",
	workspacesHeading: "Workspaces",
};

export interface OrganizationSwitcherProps {
	activeOrgId?: string | null;
	dir?: "ltr" | "rtl";
	labels?: Partial<OrganizationSwitcherLabels>;
	onCreateOrg?: (name: string, slug: string) => Promise<void>;
	onSelectOrg?: (orgId: string) => Promise<void>;
	organizations: OrganizationItem[];
}

function CreateWorkspaceDialog({
	handleCreate,
	handleCreateOpenChange,
	isCreateOpen,
	isSlugManuallyEdited,
	isSubmitting,
	labels,
	newOrgName,
	newOrgSlug,
	orgNameId,
	orgSlugId,
	setIsSlugManuallyEdited,
	setNewOrgName,
	setNewOrgSlug,
}: {
	handleCreate: (e: React.FormEvent) => Promise<void>;
	handleCreateOpenChange: (open: boolean) => void;
	isCreateOpen: boolean;
	isSlugManuallyEdited: boolean;
	isSubmitting: boolean;
	labels: OrganizationSwitcherLabels;
	newOrgName: string;
	newOrgSlug: string;
	orgNameId: string;
	orgSlugId: string;
	setIsSlugManuallyEdited: React.Dispatch<React.SetStateAction<boolean>>;
	setNewOrgName: React.Dispatch<React.SetStateAction<string>>;
	setNewOrgSlug: React.Dispatch<React.SetStateAction<string>>;
}) {
	return (
		<Dialog onOpenChange={handleCreateOpenChange} open={isCreateOpen}>
			<DialogContent className="sm:max-w-106.25" closeLabel={labels.close}>
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-lg font-bold">
						<Sparkles className="text-primary h-5 w-5" />
						{labels.createDialogTitle}
					</DialogTitle>
					<DialogDescription className="text-xs leading-relaxed">
						{labels.createDialogDescription}
					</DialogDescription>
				</DialogHeader>

				<form className="space-y-4 py-2" onSubmit={handleCreate}>
					<div className="space-y-1.5">
						<Label className="text-xs font-medium" htmlFor={orgNameId}>
							{labels.workspaceNameLabel}
						</Label>
						<Input
							id={orgNameId}
							onChange={(e) => {
								const nextName = e.target.value;
								setNewOrgName(nextName);
								if (!isSlugManuallyEdited) {
									setNewOrgSlug(sanitizeSlug(nextName));
								}
							}}
							placeholder={labels.workspaceNamePlaceholder}
							required
							value={newOrgName}
						/>
					</div>

					<div className="space-y-1.5">
						<Label className="text-xs font-medium" htmlFor={orgSlugId}>
							{labels.workspaceSlugLabel}
						</Label>
						<Input
							dir="ltr"
							id={orgSlugId}
							onChange={(e) => {
								setIsSlugManuallyEdited(true);
								setNewOrgSlug(e.target.value);
							}}
							placeholder={labels.workspaceSlugPlaceholder}
							value={newOrgSlug}
						/>
					</div>

					<DialogFooter className="pt-2">
						<Button
							onClick={() => handleCreateOpenChange(false)}
							size="sm"
							type="button"
							variant="ghost"
						>
							{labels.cancel}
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
									{labels.creating}
								</>
							) : (
								labels.createSubmit
							)}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function OrganizationSwitcher({
	organizations,
	activeOrgId,
	dir,
	labels: labelsProp,
	onSelectOrg,
	onCreateOrg,
}: OrganizationSwitcherProps) {
	const labels: OrganizationSwitcherLabels = {
		...DEFAULT_ORGANIZATION_SWITCHER_LABELS,
		...labelsProp,
	};
	const orgNameId = useId();
	const orgSlugId = useId();

	const [isOpen, setIsOpen] = useState(false);
	const [isCreateOpen, setIsCreateOpen] = useState(false);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [newOrgName, setNewOrgName] = useState("");
	const [newOrgSlug, setNewOrgSlug] = useState("");
	const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);

	const activeOrg = organizations.find((o) => o.id === activeOrgId);

	const resetCreateForm = () => {
		setNewOrgName("");
		setNewOrgSlug("");
		setIsSlugManuallyEdited(false);
	};

	const handleCreateOpenChange = (open: boolean) => {
		setIsCreateOpen(open);
		if (!open) {
			resetCreateForm();
		}
	};

	const handleSelect = async (orgId: string) => {
		if (orgId === activeOrgId) {
			setIsOpen(false);
			return;
		}

		try {
			if (onSelectOrg) {
				await onSelectOrg(orgId);
			}
			setIsOpen(false);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : labels.switchError);
		}
	};

	const handleCreate = async (e: React.FormEvent) => {
		e.preventDefault();
		const trimmedName = newOrgName.trim();
		if (!trimmedName) {
			toast.error(labels.nameRequired);
			return;
		}

		const slug = sanitizeSlug(newOrgSlug.trim() || trimmedName);
		if (!slug) {
			toast.error(labels.slugInvalid);
			return;
		}

		try {
			setIsSubmitting(true);
			if (onCreateOrg) {
				await onCreateOrg(trimmedName, slug);
			}
			setIsCreateOpen(false);
			resetCreateForm();
			toast.success(labels.createSuccess);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : labels.createError);
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<>
			<DropdownMenu dir={dir} onOpenChange={setIsOpen} open={isOpen}>
				<DropdownMenuTrigger asChild>
					<button
						aria-label={labels.selectOrganizationAriaLabel}
						className="group border-border/60 bg-muted/30 hover:border-primary/40 hover:bg-muted/60 focus-visible:ring-ring flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-xs font-medium shadow-2xs transition-all duration-200 focus-visible:ring-2 focus-visible:outline-hidden sm:gap-2.5 sm:px-3 sm:text-sm"
						type="button"
					>
						{activeOrg ? (
							<Avatar className="h-5 w-5 shrink-0 rounded-md transition-transform group-hover:scale-105">
								{activeOrg.logo ? (
									<AvatarImage
										alt={activeOrg.name}
										className="object-cover"
										src={activeOrg.logo}
									/>
								) : null}
								<AvatarFallback className="from-primary/20 via-primary/10 to-primary/5 text-primary rounded-md bg-linear-to-br text-[10px] font-bold">
									{activeOrg.name.charAt(0).toUpperCase()}
								</AvatarFallback>
							</Avatar>
						) : (
							<div className="from-primary/20 via-primary/10 to-primary/5 text-primary flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-linear-to-br text-[10px] font-bold transition-transform group-hover:scale-105">
								<Building2 className="h-3 w-3" />
							</div>
						)}
						<span className="text-foreground max-w-24 truncate sm:max-w-37.5">
							{activeOrg ? activeOrg.name : labels.selectWorkspace}
						</span>
						<ChevronsUpDown className="text-muted-foreground group-hover:text-foreground ms-0.5 h-3.5 w-3.5 opacity-60 transition-colors" />
					</button>
				</DropdownMenuTrigger>

				<DropdownMenuContent
					align="start"
					className="w-60 rounded-xl p-1.5 shadow-xl backdrop-blur-md"
				>
					<DropdownMenuLabel className="text-muted-foreground px-2 py-1.5 text-[11px] font-semibold tracking-wider uppercase">
						{labels.workspacesHeading}
					</DropdownMenuLabel>
					<DropdownMenuGroup>
						{organizations.length === 0 ? (
							<div className="text-muted-foreground px-2.5 py-3 text-center text-xs">
								{labels.emptyWorkspaces}
							</div>
						) : (
							organizations.map((org) => {
								const isSelected = org.id === activeOrgId;
								return (
									<DropdownMenuItem
										className={`flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
											isSelected
												? "bg-primary/10 text-primary font-semibold"
												: "text-foreground hover:bg-muted/50"
										}`}
										key={org.id}
										onClick={() => handleSelect(org.id)}
									>
										<div className="flex items-center gap-2.5 truncate">
											<Avatar className="h-5 w-5 shrink-0 rounded-md">
												{org.logo ? (
													<AvatarImage
														alt={org.name}
														className="object-cover"
														src={org.logo}
													/>
												) : null}
												<AvatarFallback className="bg-primary/10 text-primary rounded-md text-[10px] font-bold">
													{org.name.charAt(0).toUpperCase()}
												</AvatarFallback>
											</Avatar>
											<span className="truncate">{org.name}</span>
										</div>
										{isSelected && (
											<Check className="text-primary h-4 w-4 shrink-0" />
										)}
									</DropdownMenuItem>
								);
							})
						)}
					</DropdownMenuGroup>

					<DropdownMenuSeparator className="my-1" />

					<DropdownMenuItem
						className="text-primary focus:bg-primary/10 focus:text-primary flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium"
						onClick={() => setIsCreateOpen(true)}
					>
						<PlusCircle className="h-4 w-4" />
						{labels.createNewWorkspace}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>

			<CreateWorkspaceDialog
				handleCreate={handleCreate}
				handleCreateOpenChange={handleCreateOpenChange}
				isCreateOpen={isCreateOpen}
				isSlugManuallyEdited={isSlugManuallyEdited}
				isSubmitting={isSubmitting}
				labels={labels}
				newOrgName={newOrgName}
				newOrgSlug={newOrgSlug}
				orgNameId={orgNameId}
				orgSlugId={orgSlugId}
				setIsSlugManuallyEdited={setIsSlugManuallyEdited}
				setNewOrgName={setNewOrgName}
				setNewOrgSlug={setNewOrgSlug}
			/>
		</>
	);
}
