import {initializeApp, getApps} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Standard Firebase Google Auth provider for app sign-in
const baseGoogleProvider = new GoogleAuthProvider();
baseGoogleProvider.setCustomParameters({prompt: 'select_account'});

// Google Workspace Forms provider (requested on-demand from CRM Google Forms integration)
const workspaceProvider = new GoogleAuthProvider();
workspaceProvider.addScope('https://www.googleapis.com/auth/forms.body');
workspaceProvider.addScope('https://www.googleapis.com/auth/forms.responses.readonly');
workspaceProvider.setCustomParameters({prompt: 'consent select_account'});

let isSigningIn = false;
// Store Workspace access token strictly in memory (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export function initFirebaseAuth(
  onAuthSuccess?: (user: User) => void,
  onAuthSignedOut?: () => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onAuthSuccess?.(user);
    } else {
      cachedAccessToken = null;
      onAuthSignedOut?.();
    }
  });
}

export async function firebaseGoogleSignIn(): Promise<{user: User} | null> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, baseGoogleProvider);
    return {user: result.user};
  } finally {
    isSigningIn = false;
  }
}

export function initGoogleWorkspaceAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthSignedOut?: () => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthSignedOut?.();
    }
  });
}

export async function googleWorkspaceSignIn(): Promise<{
  user: User;
  accessToken: string;
} | null> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, workspaceProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('No Google access token returned.');
    }
    cachedAccessToken = credential.accessToken;
    return {user: result.user, accessToken: cachedAccessToken};
  } finally {
    isSigningIn = false;
  }
}

export function getWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

export async function googleWorkspaceSignOut(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}
