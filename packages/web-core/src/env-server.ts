import { z } from "zod";

export const optionalUrlSchema = z
	.string()
	.optional()
	.default("")
	.refine(
		(val) => {
			if (!val) {
				return true;
			}
			try {
				const parsed = new URL(val);
				return parsed.protocol === "http:" || parsed.protocol === "https:";
			} catch {
				return false;
			}
		},
		{ message: "Must be a valid http(s) URL" }
	);
