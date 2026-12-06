"use client";

import { ArrowLeft } from "lucide-react";
import { Dialog, DialogContent } from "../dialog";
import { AuthFeedbackContext } from "./auth-feedback";
import { useAuthFlowController } from "./auth-flow";
import type { AuthModalProviderProps } from "./auth-modal-types";
import { AuthSurfaceContext } from "./auth-surface";

export type {
	AuthModalClient,
	AuthModalProviderProps,
} from "./auth-modal-types";

export function AuthModalProvider({
	open,
	onOpenChange,
	...flowProps
}: AuthModalProviderProps) {
	const { clearPendingFlows, handleBack, renderActiveView, translations } =
		useAuthFlowController({
			...flowProps,
			active: open,
		});

	const handleOpenChange = (nextOpen: boolean) => {
		if (!nextOpen) {
			clearPendingFlows();
		}
		onOpenChange(nextOpen);
	};

	return (
		<AuthSurfaceContext value="dialog">
			<AuthFeedbackContext value={translations.feedback}>
				<Dialog onOpenChange={handleOpenChange} open={open}>
					<DialogContent
						className="flex h-dvh w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:h-auto sm:w-full sm:max-w-125 sm:rounded-lg sm:p-8"
						closeLabel={translations.feedback.close}
					>
						{/* Back Button - Only on mobile */}
						<button
							aria-label={translations.feedback.back}
							className="hover:bg-accent focus-visible:ring-ring absolute inset-s-3 top-3 z-10 inline-flex size-11 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-hidden sm:hidden"
							onClick={() => handleBack(() => handleOpenChange(false))}
							type="button"
						>
							<ArrowLeft
								aria-hidden="true"
								className="h-5 w-5 rtl:rotate-180"
							/>
						</button>

						{/* Content Container with scroll on mobile */}
						<div className="flex flex-1 items-center justify-center overflow-y-auto p-6 sm:block sm:overflow-visible sm:p-0">
							<div className="w-full max-w-md sm:max-w-none">
								{renderActiveView()}
							</div>
						</div>
					</DialogContent>
				</Dialog>
			</AuthFeedbackContext>
		</AuthSurfaceContext>
	);
}
