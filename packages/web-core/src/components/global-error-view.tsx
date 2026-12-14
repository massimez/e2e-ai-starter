"use client";

import { useEffect } from "react";

interface GlobalErrorViewProps {
	actionLabel?: string;
	description?: string;
	dir?: "ltr" | "rtl";
	error: Error & { digest?: string };
	logPrefix?: string;
	reset: () => void;
	title?: string;
}

export function GlobalErrorView({
	actionLabel = "Reload Application",
	description = "A critical unexpected error interrupted the application.",
	dir,
	error,
	logPrefix = "Root Global Error Boundary:",
	reset,
	title = "Application Error",
}: GlobalErrorViewProps) {
	useEffect(() => {
		console.error(logPrefix, error);
	}, [error, logPrefix]);

	return (
		<html dir={dir} lang="en">
			<body
				style={{
					alignItems: "center",
					backgroundColor: "var(--ge-bg)",
					color: "var(--ge-fg)",
					colorScheme: "light dark",
					display: "flex",
					flexDirection: "column",
					fontFamily:
						'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
					justifyContent: "center",
					margin: 0,
					minHeight: "100vh",
					padding: "24px",
					textAlign: "center",
				}}
			>
				<style>{`
					:root {
						--ge-bg: #ffffff;
						--ge-fg: #09090b;
						--ge-card: #fafafa;
						--ge-border: #e4e4e7;
						--ge-muted: #52525b;
						--ge-btn-bg: #18181b;
						--ge-btn-fg: #fafafa;
						--ge-focus: #18181b;
					}
					@media (prefers-color-scheme: dark) {
						:root {
							--ge-bg: #09090b;
							--ge-fg: #fafafa;
							--ge-card: #18181b;
							--ge-border: #27272a;
							--ge-muted: #a1a1aa;
							--ge-btn-bg: #fafafa;
							--ge-btn-fg: #09090b;
							--ge-focus: #fafafa;
						}
					}
					.ge-btn:focus-visible {
						outline: 2px solid var(--ge-focus);
						outline-offset: 2px;
					}
				`}</style>
				<main
					style={{
						backgroundColor: "var(--ge-card)",
						border: "1px solid var(--ge-border)",
						borderRadius: "16px",
						boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
						maxWidth: "420px",
						padding: "32px 24px",
						width: "100%",
					}}
				>
					<h1
						style={{
							fontSize: "24px",
							fontWeight: 700,
							lineHeight: 1.2,
							margin: "0 0 8px",
						}}
					>
						{title}
					</h1>
					<p
						style={{
							color: "var(--ge-muted)",
							fontSize: "14px",
							lineHeight: 1.5,
							margin: "0 0 24px",
						}}
					>
						{description}
					</p>
					<button
						className="ge-btn"
						onClick={() => reset()}
						style={{
							backgroundColor: "var(--ge-btn-bg)",
							border: "none",
							borderRadius: "8px",
							color: "var(--ge-btn-fg)",
							cursor: "pointer",
							fontSize: "14px",
							fontWeight: 500,
							height: "44px",
							padding: "0 20px",
						}}
						type="button"
					>
						{actionLabel}
					</button>
				</main>
			</body>
		</html>
	);
}
