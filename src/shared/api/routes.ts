// API route paths used by the frontend. Every request path is built here so a
// typo is a compile error instead of a runtime 404. Builders return the path
// only. Callers add query strings. Dynamic segments are encoded here.
const enc = (value: unknown) => encodeURIComponent(String(value));

// Fixed paths
export const configPath = '/api/config';
export const healthPath = '/api/health';
export const attachmentsConfigPath = '/api/attachments/config';
export const linkPreviewPath = '/api/link-preview';
export const integrationsPath = '/api/integrations';
export const githubIntegrationPath = '/api/integrations/github';
export const githubIntegrationTokenPath = '/api/integrations/github/token';
export const githubIntegrationStartPath = '/api/integrations/github/oauth/start';
export const githubIntegrationCallbackPath = '/api/integrations/github/callback';
export const githubReposPath = '/api/integrations/github/repos';
export const githubItemsPath = '/api/integrations/github/items';
export const githubBranchesPath = '/api/integrations/github/branches';
export const githubCommitsPath = '/api/integrations/github/commits';
export const githubBoardRepoPath = '/api/integrations/github/board-repo';
export const githubWebhookPath = '/api/webhooks/github';
export const refreshGitBatchPath = '/api/integrations/git/refresh-batch';
export const githubCommentsPath = '/api/integrations/github/comments';
export const githubIssuesPath = '/api/integrations/github/issues';
export const githubIssueStatePath = '/api/integrations/github/issues/state';
export const resolveGitIntegrationPath = '/api/integrations/git/resolve';
export const stockImagesPath = '/api/stock-images';
export const stockImageFilePath = (source: string) => `/api/stock-images/file?src=${enc(source)}`;
export const boardTemplatesPath = '/api/board-templates';
export const boardsSubscribePath = '/api/boards/subscribe';
export const sharedBoardsPath = '/api/shared-boards';
export const trashPath = '/api/trash';
export const searchPath = '/api/search';
export const searchMatchesPath = '/api/search/matches';
export const searchPeoplePath = '/api/search/people';
export const boardLinkCandidatesPath = '/api/board-link-candidates';
export const boardLinkMetadataPath = '/api/board-link-metadata';
export const notificationEmailPath = '/api/notifications/email';
export const notificationsPath = '/api/notifications';
export const notificationsRevalidatePath = '/api/notifications/revalidate';
export const notificationsReadPath = '/api/notifications/read';
export const labelsPath = '/api/labels';
export const editorLinksAcceptPath = '/api/editor-links/accept';
export const invitesAcceptPath = '/api/invites/accept';

// Auth and account
export const authMePath = '/api/auth/me';
export const authLogoutPath = '/api/auth/logout';
export const authVerifyPasswordPath = '/api/auth/verify-password';
export const authPasswordResetRequestPath = '/api/auth/password-reset/request';
export const authPasswordResetConfirmPath = '/api/auth/password-reset/confirm';
export const authFederatedStartPath = '/api/auth/federated/start';
export const authFederatedCallbackPath = '/api/auth/federated/callback';
export const authGoogleStartPath = '/api/auth/google/start';
export const authAppleStartPath = '/api/auth/apple/start';
export const authModePath = (mode: string) => `/api/auth/${mode}`;
export const accountPath = '/api/account';
export const accountProfilePath = '/api/account/profile';
export const accountAdminPanelPath = '/api/account/admin-panel';
export const accountPasswordPath = '/api/account/password';
export const accountSettingsPath = '/api/account/settings';
export const accountProfilePhotoPath = '/api/account/profile-photo';
export const accountGooglePath = '/api/account/google';
export const accountGoogleLinkStartPath = '/api/account/google/link/start';
export const accountApplePath = '/api/account/apple';
export const accountAppleLinkStartPath = '/api/account/apple/link/start';
export const quickNotesPath = '/api/account/quick-notes';
export const quickNoteTransferPath = (id: unknown) => `${quickNotesPath}/${enc(id)}/transfer`;

// Labels, elements, synced notes, board references
export const labelPath = (id: unknown) => `${labelsPath}/${enc(id)}`;
export const labelUsagePath = (id: unknown) => `${labelPath(id)}/usage`;
export const elementPath = (id: unknown) => `/api/elements/${enc(id)}`;
export const syncedNoteLocationsPath = (id: unknown) => `/api/synced-notes/${enc(id)}/locations`;
export const boardReferenceOriginalLocationPath = (id: unknown) => `/api/board-references/${enc(id)}/original-location`;

// Boards. The `shared` argument selects the shared-boards collection.
export const boardPath = (id: unknown) => `/api/boards/${enc(id)}`;
export const sharedBoardPath = (id: unknown) => `${sharedBoardsPath}/${enc(id)}`;
export const boardPathFor = (shared: boolean, id: unknown) => (shared ? sharedBoardPath(id) : boardPath(id));
export const boardCloneManifestPath = (shared: boolean, id: unknown) => `${boardPathFor(shared, id)}/clone-manifest`;
export const boardOperationsPath = (shared: boolean, id: unknown) => `${boardPathFor(shared, id)}/operations`;
export const boardAttachmentsPath = (shared: boolean, id: unknown) => `${boardPathFor(shared, id)}/attachments`;
export const boardTrashPath = (shared: boolean, id: unknown) => `${boardPathFor(shared, id)}/trash`;
export const boardTrashItemPreviewPath = (shared: boolean, id: unknown, itemId: unknown) => `${boardTrashPath(shared, id)}/${enc(itemId)}/preview`;
export const boardAssigneesPath = (id: unknown) => `${boardPath(id)}/assignees`;
export const boardMembersPath = (id: unknown) => `${boardPath(id)}/members`;
export const boardMemberPath = (id: unknown, userId: unknown) => `${boardMembersPath(id)}/${enc(userId)}`;
export const boardInvitationSendEmailPath = (id: unknown, inviteId: unknown) => `${boardPath(id)}/invitations/${enc(inviteId)}/send-email`;
// kind is a collection segment such as `members` or `invites`
export const boardAccessEntryPath = (id: unknown, kind: string, entryId: unknown) => `${boardPath(id)}/${kind}/${enc(entryId)}`;
export const boardEditorLinkPath = (id: unknown) => `${boardPath(id)}/editor-link`;
export const boardPublicLinkPath = (id: unknown) => `${boardPath(id)}/public-link`;
export const boardPublicLinkPasswordPath = (id: unknown) => `${boardPublicLinkPath(id)}/password`;
export const boardNotificationPreferencePath = (id: unknown) => `${boardPath(id)}/notification-preference`;
export const boardMentionCandidatesPath = (id: unknown) => `${boardPath(id)}/mention-candidates`;

// Owner publish preview
export const publishPreviewPath = (rootId: unknown) => `${boardPath(rootId)}/publish-preview`;
export const publishPreviewBoardPath = (rootId: unknown, boardId: unknown) => `${publishPreviewPath(rootId)}/boards/${enc(boardId)}`;
export const publishPreviewFilesPath = (rootId: unknown) => `${publishPreviewPath(rootId)}/files`;
export const publishPreviewFeedbackOperationsPath = (rootId: unknown, boardId: unknown) => `${publishPreviewBoardPath(rootId, boardId)}/feedback-operations`;

// Public links
export const publicBoardPath = (token: unknown) => `/api/public/${enc(token)}`;
export const publicSubBoardPath = (token: unknown, boardId: unknown) => `${publicBoardPath(token)}/boards/${enc(boardId)}`;
export const publicReportPath = (token: unknown) => `${publicBoardPath(token)}/report`;
export const publicViewPath = (token: unknown) => `${publicBoardPath(token)}/view`;
export const publicUnlockPath = (token: unknown) => `${publicBoardPath(token)}/unlock`;
export const publicFilesPath = (token: unknown) => `${publicBoardPath(token)}/files`;
