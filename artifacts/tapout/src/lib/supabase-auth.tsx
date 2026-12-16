import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createClient, type Session, type User as SupabaseUser } from "@supabase/supabase-js";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import { Link, useLocation } from "wouter";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!supabaseUrl || !publishableKey) throw new Error("Supabase URL and publishable key are required.");

export const supabase = createClient(supabaseUrl, publishableKey);

type AuthContextValue = {
  session: Session | null;
  user: SupabaseUser | null;
  isLoaded: boolean;
  isGuestMode: boolean;
  signOut: () => Promise<void>;
  continueAsGuest: () => Promise<void>;
};
const AuthContext = createContext<AuthContextValue | null>(null);

export function SupabaseAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isGuestMode, setIsGuestMode] = useState(false);

  useEffect(() => {
    let receivedAuthEvent = false;
    setAuthTokenGetter(async () => (await supabase.auth.getSession()).data.session?.access_token ?? null);
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      receivedAuthEvent = true;
      setSession(nextSession);
      if (nextSession?.user) setIsGuestMode(false);
      setIsLoaded(true);
    });
    void supabase.auth.getSession().then(({ data: sessionData, error }) => {
      if (error) console.error("Could not load Supabase session", error.message);
      if (!receivedAuthEvent) setSession(sessionData.session);
      setIsLoaded(true);
    });
    return () => {
      data.subscription.unsubscribe();
      setAuthTokenGetter(null);
    };
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setIsGuestMode(false);
  }, []);
  const continueAsGuest = useCallback(async () => {
    if (session?.user) return;
    const { error } = await supabase.auth.signInAnonymously({ options: { data: { full_name: "Guest shopper" } } });
    if (error) {
      if (/anonymous sign-ins are disabled/i.test(error.message)) {
        setIsGuestMode(true);
        return;
      }
      throw error;
    }
    setIsGuestMode(false);
  }, [session?.user]);

  const value = useMemo(() => ({
    session,
    user: session?.user ?? null,
    isLoaded,
    isGuestMode,
    signOut,
    continueAsGuest,
  }), [session, isLoaded, isGuestMode, signOut, continueAsGuest]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function useAuthContext() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("SupabaseAuthProvider is missing.");
  return context;
}

export function useSupabaseAuth() {
  return useAuthContext();
}

export function useUser() {
  const { user, isLoaded } = useAuthContext();
  const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const fullName = typeof metadata.full_name === "string" ? metadata.full_name : "";
  const [firstName = "", ...last] = fullName.split(/\s+/).filter(Boolean);
  const email = user?.email ?? "";
  return {
    isLoaded,
    isSignedIn: Boolean(user),
    user: user ? {
      id: user.id,
      firstName,
      lastName: last.join(" "),
      fullName: fullName || (user.is_anonymous ? "Guest shopper" : email),
      primaryEmailAddress: { emailAddress: email },
      imageUrl: typeof metadata.avatar_url === "string" ? metadata.avatar_url : "",
      isAnonymous: Boolean(user.is_anonymous),
    } : null,
  };
}

export function Show({ when, children }: { when: "signed-in" | "signed-out"; children: ReactNode }) {
  const { isSignedIn, isLoaded } = useUser();
  if (!isLoaded) return null;
  return (when === "signed-in" ? isSignedIn : !isSignedIn) ? <>{children}</> : null;
}

type AuthFormProps = { signInUrl?: string; signUpUrl?: string; routing?: string; path?: string };
function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const [, setLocation] = useLocation();
  const { isLoaded, isSignedIn, user } = useUser();
  const isSignUp = mode === "sign-up";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (isLoaded && isSignedIn && !user?.isAnonymous) setLocation("/");
  }, [isLoaded, isSignedIn, user?.isAnonymous, setLocation]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setPending(true);
    try {
      if (isSignUp) {
        const { data: current } = await supabase.auth.getUser();
        if (current.user?.is_anonymous) {
          const { data, error: upgradeError } = await supabase.auth.updateUser({
            email: email.trim(),
            password,
            data: { full_name: fullName.trim() },
          });
          if (upgradeError) throw upgradeError;
          if (data.user.email_confirmed_at) setLocation("/");
          else setNotice("Check your email to confirm your account. Your guest basket will stay with this account.");
        } else {
          const { data, error: signUpError } = await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: { data: { full_name: fullName.trim() } },
          });
          if (signUpError) throw signUpError;
          if (data.session) setLocation("/");
          else setNotice("Check your email to confirm your account, then sign in.");
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (signInError) throw signInError;
        setLocation("/");
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Authentication failed. Try again.");
    } finally {
      setPending(false);
    }
  }

  return <form onSubmit={submit} className="w-full rounded-2xl border border-border bg-card p-6 shadow-sm">
    <h2 className="mb-5 text-xl font-extrabold">{isSignUp ? "Create your TAPOUT account" : "Sign in to TAPOUT"}</h2>
    {isSignUp && <label className="mb-4 block text-sm font-semibold">Full name<input autoComplete="name" required maxLength={160} value={fullName} onChange={(event) => setFullName(event.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 font-normal outline-none focus:border-primary"/></label>}
    <label className="mb-4 block text-sm font-semibold">Email<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 font-normal outline-none focus:border-primary"/></label>
    <label className="mb-4 block text-sm font-semibold">Password<input type="password" autoComplete={isSignUp ? "new-password" : "current-password"} required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 font-normal outline-none focus:border-primary"/></label>
    {error && <p role="alert" className="mb-3 text-sm font-semibold text-red-600">{error}</p>}
    {notice && <p role="status" className="mb-3 text-sm font-semibold text-emerald-700">{notice}</p>}
    <button disabled={pending} className="w-full rounded-full bg-primary px-5 py-3 font-bold text-white disabled:opacity-50">{pending ? "Please wait…" : isSignUp ? "Sign Up" : "Sign In"}</button>
    <p className="mt-4 text-center text-sm text-muted-foreground">{isSignUp ? "Already have an account?" : "New to TAPOUT?"}{" "}
      <Link href={isSignUp ? "/sign-in" : "/sign-up"} className="font-bold text-primary">{isSignUp ? "Sign In" : "Sign Up"}</Link>
    </p>
  </form>;
}

export function SignIn(props: AuthFormProps) {
  void props;
  return <AuthForm mode="sign-in"/>;
}
export function SignUp(props: AuthFormProps) {
  void props;
  return <AuthForm mode="sign-up"/>;
}

export type TapoutUser = ReturnType<typeof useUser>["user"];
