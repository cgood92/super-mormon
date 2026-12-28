import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type Auth,
} from "firebase/auth";
import {
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import type { FirebaseWebConfig } from "./cloud-config";
import { readCompleted, type StoryId } from "./progression";
import type { CloudAuthBackend } from "./cloud-sync";

export const CLOUD_SCHEMA_VERSION = 1;

export class AuthCancelledError extends Error {
  readonly cancelled = true;
  constructor() {
    super("Sign-in cancelled.");
    this.name = "AuthCancelledError";
  }
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";

  switch (code) {
    case "auth/popup-blocked":
      return "Pop-up was blocked by your browser. Allow pop-ups for this site and try again.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Email or password didn’t match. Try again or reset your password.";
    case "auth/email-already-in-use":
      return "An account already exists with this email. Try signing in instead.";
    case "auth/weak-password":
      return "Choose a password with at least 6 characters.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Could not reach the sign-in service. Check your connection and try again.";
    case "auth/account-exists-with-different-credential":
      return "This email is already linked to another sign-in method.";
    case "auth/unauthorized-domain":
      return "Sign-in is not enabled for this domain yet.";
    default:
      return "Could not complete sign-in. Please try again.";
  }
}

function isPopupCancelled(error: unknown): boolean {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  return (
    code === "auth/popup-closed-by-user" ||
    code === "auth/cancelled-popup-request"
  );
}

function getOrCreateApp(config: FirebaseWebConfig): FirebaseApp {
  const existing = getApps().find((app) => app.name === "super-mormon");
  if (existing) return existing;
  return initializeApp(config, "super-mormon");
}

function userDocRef(db: Firestore, uid: string) {
  return doc(db, "users", uid);
}

export function createFirebaseBackend(
  config: FirebaseWebConfig,
): CloudAuthBackend {
  const app = getOrCreateApp(config);
  const auth: Auth = getAuth(app);
  const db: Firestore = getFirestore(app);
  const googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: "select_account" });

  return {
    onAuthStateChanged(listener) {
      return onAuthStateChanged(auth, (user) => {
        listener(user ? user.uid : null);
      });
    },

    async signInWithGoogle() {
      try {
        const result = await signInWithPopup(auth, googleProvider);
        return result.user.uid;
      } catch (error) {
        if (isPopupCancelled(error)) throw new AuthCancelledError();
        throw new Error(formatFirebaseAuthError(error));
      }
    },

    async signInWithEmail(email, password) {
      try {
        const result = await signInWithEmailAndPassword(
          auth,
          email.trim(),
          password,
        );
        return result.user.uid;
      } catch (error) {
        throw new Error(formatFirebaseAuthError(error));
      }
    },

    async createAccountWithEmail(email, password) {
      try {
        const result = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password,
        );
        return result.user.uid;
      } catch (error) {
        throw new Error(formatFirebaseAuthError(error));
      }
    },

    async sendPasswordReset(email) {
      try {
        await sendPasswordResetEmail(auth, email.trim());
      } catch (error) {
        throw new Error(formatFirebaseAuthError(error));
      }
    },

    async signOut() {
      await firebaseSignOut(auth);
    },

    async readUserProgress(uid) {
      const snap = await getDoc(userDocRef(db, uid));
      if (!snap.exists()) return null;
      const data = snap.data();
      const rawCompleted =
        typeof data === "object" &&
        data !== null &&
        typeof data.progress === "object" &&
        data.progress !== null &&
        "completed" in data.progress
          ? (data.progress as { completed?: unknown }).completed
          : [];
      return [...readCompleted(rawCompleted)];
    },

    async writeUserProgress(uid, completed) {
      await setDoc(userDocRef(db, uid), {
        schemaVersion: CLOUD_SCHEMA_VERSION,
        progress: {
          completed: [...completed],
        },
        updatedAt: serverTimestamp(),
      });
    },
  };
}
