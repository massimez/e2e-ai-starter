"use client";

import { createContext, useContext } from "react";
import enTranslations from "./translations/en.json";

export const AuthFeedbackContext = createContext(enTranslations.feedback);

export function useAuthFeedback() {
	return useContext(AuthFeedbackContext);
}
