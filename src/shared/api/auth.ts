/**
 * How the API client gets a bearer token. The app wires a real provider (MSAL, plan
 * 08) at start-up; with sign-in turned off on the server there is none and requests
 * go out without an `Authorization` header.
 */
export interface AuthProvider {
  /** The current access token, or null when there is none (or sign-in is off). */
  getToken(): Promise<string | null>;
  /**
   * Get a fresh token after the API said 401 (silent renewal). Null when that is not
   * possible; the caller then shows the sign-in prompt.
   */
  refreshToken?(): Promise<string | null>;
  /** Called when a request is still 401 after a refresh: the session is over. */
  onSessionExpired?(): void;
}

export const noAuth: AuthProvider = { getToken: async () => null };
