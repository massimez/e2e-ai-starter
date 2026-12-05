import { relations } from "drizzle-orm";
import { knowledgeChunks, knowledgeDocuments } from "../knowledge";
import { auditLog } from "./audit";
import { billingOrder, billingPack, billingPackPrice } from "./billing";
import {
	notification,
	notificationPreference,
	pushSubscription,
} from "./notification";
import {
	invitation,
	member,
	organization,
	organizationRole,
} from "./organization";
import { account, session, twoFactor } from "./session";
import { organizationStorageLimits, storageFolders, uploads } from "./storage";
import { user } from "./user";
import { walletEntry, workspaceWallet } from "./wallet";

export const userRelations = relations(user, ({ many, one }) => ({
	accounts: many(account),
	auditLogs: many(auditLog),
	billingOrders: many(billingOrder),
	defaultOrganization: one(organization, {
		fields: [user.defaultOrganizationId],
		references: [organization.id],
	}),
	memberships: many(member),
	notificationPreferences: many(notificationPreference),
	notifications: many(notification),
	pushSubscriptions: many(pushSubscription),
	sentInvitations: many(invitation),
	sessions: many(session),
	twoFactors: many(twoFactor),
	uploads: many(uploads),
	walletEntries: many(walletEntry),
}));

export const sessionRelations = relations(session, ({ one }) => ({
	activeOrganization: one(organization, {
		fields: [session.activeOrganizationId],
		references: [organization.id],
	}),
	user: one(user, {
		fields: [session.userId],
		references: [user.id],
	}),
}));

export const accountRelations = relations(account, ({ one }) => ({
	user: one(user, {
		fields: [account.userId],
		references: [user.id],
	}),
}));

export const twoFactorRelations = relations(twoFactor, ({ one }) => ({
	user: one(user, {
		fields: [twoFactor.userId],
		references: [user.id],
	}),
}));

export const organizationRelations = relations(
	organization,
	({ many, one }) => ({
		billingOrders: many(billingOrder),
		invitations: many(invitation),
		knowledgeDocuments: many(knowledgeDocuments),
		members: many(member),
		notifications: many(notification),
		roles: many(organizationRole),
		storageFolders: many(storageFolders),
		storageLimit: one(organizationStorageLimits, {
			fields: [organization.id],
			references: [organizationStorageLimits.organizationId],
		}),
		uploads: many(uploads),
		wallet: one(workspaceWallet),
	})
);

export const memberRelations = relations(member, ({ one }) => ({
	organization: one(organization, {
		fields: [member.organizationId],
		references: [organization.id],
	}),
	user: one(user, {
		fields: [member.userId],
		references: [user.id],
	}),
}));

export const invitationRelations = relations(invitation, ({ one }) => ({
	inviter: one(user, {
		fields: [invitation.inviterId],
		references: [user.id],
	}),
	organization: one(organization, {
		fields: [invitation.organizationId],
		references: [organization.id],
	}),
}));

export const organizationRoleRelations = relations(
	organizationRole,
	({ one }) => ({
		organization: one(organization, {
			fields: [organizationRole.organizationId],
			references: [organization.id],
		}),
	})
);

export const organizationStorageLimitsRelations = relations(
	organizationStorageLimits,
	({ one }) => ({
		organization: one(organization, {
			fields: [organizationStorageLimits.organizationId],
			references: [organization.id],
		}),
	})
);

export const storageFoldersRelations = relations(
	storageFolders,
	({ many, one }) => ({
		children: many(storageFolders, { relationName: "folder_hierarchy" }),
		organization: one(organization, {
			fields: [storageFolders.organizationId],
			references: [organization.id],
		}),
		parent: one(storageFolders, {
			fields: [storageFolders.parentId],
			references: [storageFolders.id],
			relationName: "folder_hierarchy",
		}),
		uploads: many(uploads),
	})
);

export const uploadsRelations = relations(uploads, ({ one }) => ({
	folder: one(storageFolders, {
		fields: [uploads.folderId],
		references: [storageFolders.id],
	}),
	knowledgeDocument: one(knowledgeDocuments, {
		fields: [uploads.id],
		references: [knowledgeDocuments.uploadId],
	}),
	organization: one(organization, {
		fields: [uploads.organizationId],
		references: [organization.id],
	}),
	user: one(user, {
		fields: [uploads.userId],
		references: [user.id],
	}),
}));

export const knowledgeDocumentsRelations = relations(
	knowledgeDocuments,
	({ many, one }) => ({
		chunks: many(knowledgeChunks),
		organization: one(organization, {
			fields: [knowledgeDocuments.organizationId],
			references: [organization.id],
		}),
		upload: one(uploads, {
			fields: [knowledgeDocuments.uploadId],
			references: [uploads.id],
		}),
	})
);

export const knowledgeChunksRelations = relations(
	knowledgeChunks,
	({ one }) => ({
		document: one(knowledgeDocuments, {
			fields: [knowledgeChunks.documentId],
			references: [knowledgeDocuments.id],
		}),
		organization: one(organization, {
			fields: [knowledgeChunks.organizationId],
			references: [organization.id],
		}),
		upload: one(uploads, {
			fields: [knowledgeChunks.uploadId],
			references: [uploads.id],
		}),
	})
);

export const notificationRelations = relations(notification, ({ one }) => ({
	organization: one(organization, {
		fields: [notification.organizationId],
		references: [organization.id],
	}),
	user: one(user, {
		fields: [notification.userId],
		references: [user.id],
	}),
}));

export const notificationPreferenceRelations = relations(
	notificationPreference,
	({ one }) => ({
		user: one(user, {
			fields: [notificationPreference.userId],
			references: [user.id],
		}),
	})
);

export const pushSubscriptionRelations = relations(
	pushSubscription,
	({ one }) => ({
		user: one(user, {
			fields: [pushSubscription.userId],
			references: [user.id],
		}),
	})
);

export const auditLogRelations = relations(auditLog, ({ one }) => ({
	user: one(user, {
		fields: [auditLog.userId],
		references: [user.id],
	}),
}));

export const billingPackRelations = relations(billingPack, ({ many }) => ({
	orders: many(billingOrder),
	prices: many(billingPackPrice),
}));

export const billingPackPriceRelations = relations(
	billingPackPrice,
	({ one }) => ({
		pack: one(billingPack, {
			fields: [billingPackPrice.packId],
			references: [billingPack.id],
		}),
	})
);

export const billingOrderRelations = relations(billingOrder, ({ one }) => ({
	actor: one(user, {
		fields: [billingOrder.actorId],
		references: [user.id],
	}),
	organization: one(organization, {
		fields: [billingOrder.organizationId],
		references: [organization.id],
	}),
	pack: one(billingPack, {
		fields: [billingOrder.packId],
		references: [billingPack.id],
	}),
	walletEntry: one(walletEntry, {
		fields: [billingOrder.walletEntryId],
		references: [walletEntry.id],
	}),
}));

export const workspaceWalletRelations = relations(
	workspaceWallet,
	({ many, one }) => ({
		entries: many(walletEntry),
		organization: one(organization, {
			fields: [workspaceWallet.organizationId],
			references: [organization.id],
		}),
	})
);

export const walletEntryRelations = relations(walletEntry, ({ one }) => ({
	actor: one(user, {
		fields: [walletEntry.actorId],
		references: [user.id],
	}),
	wallet: one(workspaceWallet, {
		fields: [walletEntry.organizationId],
		references: [workspaceWallet.organizationId],
	}),
}));
