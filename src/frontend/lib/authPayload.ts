/** Keep login and session-reload auth state in the same shape. */
export const authFromPayload = (data: any) => ({
  userId: data.userId,
  username: data.username,
  firstName: data.firstName,
  lastName: data.lastName,
  email: data.email,
  settings: data.settings,
  homeBoardId: data.homeBoardId
});
