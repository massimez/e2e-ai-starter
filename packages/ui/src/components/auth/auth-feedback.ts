"use client";

import { createContext, useContext } from "react";
import defaults from "./translations.json";

export const AuthFeedbackContext = createContext(defaults.en.feedback);

export function useAuthFeedback() {
	return useContext(AuthFeedbackContext);
}
