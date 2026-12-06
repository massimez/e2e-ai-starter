"use client";

import {
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { cn } from "@workspace/ui/lib/utils";
import { type ComponentProps, createContext, useContext } from "react";

export type AuthSurface = "dialog" | "inline";
export type AuthHeadingLevel = "h1" | "h2";

export const AuthSurfaceContext = createContext<AuthSurface>("dialog");
export const AuthHeadingLevelContext = createContext<AuthHeadingLevel>("h1");

export function AuthHeader({ className, ...props }: ComponentProps<"div">) {
	const surface = useContext(AuthSurfaceContext);
	if (surface === "dialog") {
		return <DialogHeader className={className} {...props} />;
	}
	return (
		<div
			className={cn("flex flex-col gap-2 text-center sm:text-start", className)}
			{...props}
		/>
	);
}

export function AuthTitle({ className, ...props }: ComponentProps<"h1">) {
	const surface = useContext(AuthSurfaceContext);
	const headingLevel = useContext(AuthHeadingLevelContext);
	if (surface === "dialog") {
		return <DialogTitle className={className} {...props} />;
	}
	const headingClassName = cn("text-lg leading-none font-semibold", className);
	if (headingLevel === "h2") {
		return <h2 className={headingClassName} {...props} />;
	}
	return <h1 className={headingClassName} {...props} />;
}

export function AuthDescription({ className, ...props }: ComponentProps<"p">) {
	const surface = useContext(AuthSurfaceContext);
	if (surface === "dialog") {
		return <DialogDescription className={className} {...props} />;
	}
	return (
		<p className={cn("text-muted-foreground text-sm", className)} {...props} />
	);
}

export function AuthFooter({ className, ...props }: ComponentProps<"div">) {
	const surface = useContext(AuthSurfaceContext);
	if (surface === "dialog") {
		return <DialogFooter className={className} {...props} />;
	}
	return (
		<div
			className={cn(
				"flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
				className
			)}
			{...props}
		/>
	);
}
